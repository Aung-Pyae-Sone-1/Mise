import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../lib/db";
import { dailySales, salesSummary, weeklyDishSales } from "../lib/queries/sales";
import { createWorld, removeBusinesses, type World } from "./helpers/world";

// The owner's dashboard numbers on a small, hand-made history. The last day with
// sales is Wed 25 Nov 2026, so the current week is Mon 23 Nov to Wed 25 Nov.
//
//   Soup  Mon 23 Nov  1 x ฿90   (an older price)  -> this week ฿290
//         Wed 25 Nov  2 x ฿100
//         Wed 18 Nov  3 x ฿100                     -> week of 16 Nov ฿300
//         Tue 20 Oct  9 x ฿100                     -> before the 5 weeks shown
//   Old   Tue 17 Nov  1 x ฿50   (off the menu now)  -> week of 16 Nov ฿50
//   Cake  never sold (on the menu)                 -> listed with 0
//   Gone  never sold (off the menu)                -> not listed
//
//   last 7 days 19-25 Nov: ฿290; the 7 days before, 12-18 Nov: ฿350; change -17.1%

let w: World;
let a: number;
let empty: number;
let full: number; // a business whose newest week is complete (last sale on a Sunday)

beforeAll(async () => {
  w = await createWorld("salesdash");
  a = w.ownerA.businessId;
  const id = async (sql: string, params: unknown[]) => (await pool.query(sql, params)).rows[0].id as number;
  const dish = (name: string, active: boolean) =>
    id("INSERT INTO menu_items (business_id, name, price, active) VALUES ($1, $2, 100, $3) RETURNING id", [a, name, active]);
  const soup = await dish("Soup", true);
  await dish("Cake", true);
  const old = await dish("Old", false);
  await dish("Gone", false);

  const upload = await id(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 'test.csv', '2026-10-20', '2026-11-25', 'imported') RETURNING id`, [a, w.ownerA.id]);
  const sale = (menuItem: number, day: string, qty: number, price: number) =>
    pool.query("INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, $6)",
      [a, menuItem, upload, day, qty, price]);
  await sale(soup, "2026-11-23", 1, 90);
  await sale(soup, "2026-11-25", 2, 100);
  await sale(soup, "2026-11-18", 3, 100);
  await sale(soup, "2026-10-20", 9, 100);
  await sale(old, "2026-11-17", 1, 50);

  // Business B sold later (Mon 30 Nov), and nothing in the 7 days before.
  const uploadB = await id(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 'b.csv', '2026-11-30', '2026-11-30', 'imported') RETURNING id`, [w.ownerB.businessId, w.ownerB.id]);
  await pool.query("INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, '2026-11-30', 9, 100)",
    [w.ownerB.businessId, w.menuItemB, uploadB]);

  empty = (await pool.query("INSERT INTO businesses (name) VALUES ($1) RETURNING id", [`Empty ${Date.now()}`])).rows[0].id;

  // "full": Pie sold more in the week of 16 Nov, Tart more in the week of 23 Nov,
  // which is complete (its last day, Sun 29 Nov, has sales).
  full = (await pool.query("INSERT INTO businesses (name) VALUES ($1) RETURNING id", [`Full week ${Date.now()}`])).rows[0].id;
  const fullOwner = await id(
    `INSERT INTO users (business_id, name, username, email, password_hash, role)
     VALUES ($1, 'f', $2, $2 || '@test.invalid', 'not-a-hash', 'owner') RETURNING id`, [full, `full_${Date.now()}`]);
  const fullDish = (name: string) =>
    id("INSERT INTO menu_items (business_id, name, price) VALUES ($1, $2, 100) RETURNING id", [full, name]);
  const pie = await fullDish("Pie");
  const tart = await fullDish("Tart");
  const uploadF = await id(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 'f.csv', '2026-11-18', '2026-11-29', 'imported') RETURNING id`, [full, fullOwner]);
  for (const [dish, day, qty] of [[pie, "2026-11-18", 9], [tart, "2026-11-18", 1], [pie, "2026-11-24", 1], [tart, "2026-11-29", 5]] as const) {
    await pool.query("INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, 100)",
      [full, dish, uploadF, day, qty]);
  }
});

afterAll(async () => {
  await removeBusinesses([empty, full]);
  await w.cleanup();
  await pool.end();
});

describe("sales summary", () => {
  it("compares the last 7 days with the 7 days before, at the prices of the day", async () => {
    expect(await salesSummary(a)).toEqual({
      from: "2026-11-19", to: "2026-11-25", sales: "290.00", previous_sales: "350.00",
      change_percent: "-17.1", // 290 / 350 = 0.8286
    });
  });

  it("gives no percentage when the 7 days before had no sales", async () => {
    expect(await salesSummary(w.ownerB.businessId)).toMatchObject({ sales: "900.00", previous_sales: "0", change_percent: null });
  });

  it("is null for a business without sales", async () => {
    expect(await salesSummary(empty)).toBeNull();
  });
});

describe("daily sales", () => {
  it("has every day of the period, with 0 for days without sales", async () => {
    expect(await dailySales(a, { from: "2026-11-19", to: "2026-11-25", days: 7 })).toEqual([
      { day: "2026-11-19", sales: "0" }, { day: "2026-11-20", sales: "0" }, { day: "2026-11-21", sales: "0" },
      { day: "2026-11-22", sales: "0" }, { day: "2026-11-23", sales: "90.00" }, { day: "2026-11-24", sales: "0" },
      { day: "2026-11-25", sales: "200.00" },
    ]);
  });
});

describe("sales per dish per week", () => {
  it("shows Monday-to-Sunday weeks, the current one only up to the last day with sales", async () => {
    expect((await weeklyDishSales(a))?.weeks).toEqual([
      { start: "2026-10-26", end: "2026-11-01", days: 7 },
      { start: "2026-11-02", end: "2026-11-08", days: 7 },
      { start: "2026-11-09", end: "2026-11-15", days: 7 },
      { start: "2026-11-16", end: "2026-11-22", days: 7 },
      { start: "2026-11-23", end: "2026-11-25", days: 3 },
    ]);
  });

  it("lists every dish on the menu and dishes taken off it that sold, best in the last full week first", async () => {
    // The newest week (23-25 Nov) has only 3 days, so the order comes from the week of 16 Nov:
    // Soup ฿300, Old ฿50, Cake ฿0. (Sorted by the 3-day week, Old and Cake would both be 0.)
    const r = await weeklyDishSales(a);
    expect(r?.dishes.map((d) => [d.name, d.sales])).toEqual([
      ["Soup", ["0", "0", "0", "300.00", "290.00"]], // the 20 Oct sale is before the first week
      ["Old", ["0", "0", "0", "50.00", "0"]], // off the menu, but sold in these weeks
      ["Cake", ["0", "0", "0", "0", "0"]], // on the menu, never sold: shown
    ]); // "Gone" (off the menu, never sold) is not listed
    expect(r?.totals).toEqual(["0", "0", "0", "350.00", "290.00"]);
  });

  it("sorts by the newest week when it is complete (the last sale is on a Sunday)", async () => {
    const r = await weeklyDishSales(full);
    expect(r?.weeks.at(-1)).toEqual({ start: "2026-11-23", end: "2026-11-29", days: 7 });
    expect(r?.dishes.map((d) => [d.name, d.sales.slice(-2)])).toEqual([
      ["Tart", ["100.00", "500.00"]], // ฿500 in the newest, complete week
      ["Pie", ["900.00", "100.00"]], // better the week before, but that week is not the one used
    ]);
  });

  it("never mixes in another business, and is null without sales", async () => {
    const b = await weeklyDishSales(w.ownerB.businessId);
    expect(b?.dishes.map((d) => d.menu_item_id)).toEqual([w.menuItemB]);
    expect(b?.weeks.at(-1)).toEqual({ start: "2026-11-30", end: "2026-11-30", days: 1 });
    expect(await weeklyDishSales(empty)).toBeNull();
  });
});
