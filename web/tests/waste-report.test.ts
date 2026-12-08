import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../lib/db";
import { getWasteReport, type WasteLine } from "../lib/queries/waste";
import { createWorld, type World } from "./helpers/world";

// The waste report on a small, hand-made history. Default hours (close 22:00),
// so a business day is a calendar day. Period: 1 to 7 Nov.
//
//            flour (฿0.10/g, recipe: Bread uses 100 g)
//   1 Nov    count 1000
//   2 Nov    Bread x5 (expected 500), discard 50, correction -30, count 400 -> actual 1000 - 50 - 400 = 550
//   3 Nov    Bread x3 (expected 300), NOT counted                          -> no usage row
//   4 Nov    loss 20, count 200 (no 3 Nov count to start from)            -> no usage row
//   5 Nov    Bread x2 (expected 200), count 20                             -> actual 200 - 20 = 180
//   10 Nov   discard 99 (outside the period)
//
//   over-use: 2 days, expected 700, actual 730, +30 g (+4.3%), ฿3.00
//   waste:    thrown away 50, lost 20, ฿7.00

const period = { from: "2026-11-01", to: "2026-11-07", days: 7 as const };
let w: World;
let a: number;

beforeAll(async () => {
  w = await createWorld("waste");
  a = w.ownerA.businessId;
  const id = async (sql: string, params: unknown[]) => (await pool.query(sql, params)).rows[0].id as number;
  const ing = (name: string, cost: string | null) =>
    id("INSERT INTO ingredients (business_id, name, unit, cost_per_unit) VALUES ($1, $2, 'g', $3) RETURNING id", [a, name, cost]);
  const count = (i: number, day: string, qty: number) =>
    pool.query("INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at) VALUES ($1, $2, $3)", [i, qty, `${day} 22:00+07`]);
  const adjust = (i: number, day: string, qty: number, reason: string) =>
    pool.query("INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ($1, $2, $3, $4)", [i, qty, reason, day]);

  const flour = await ing("flour", "0.1");
  const salt = await ing("salt", null); // no cost per unit
  const sugar = await ing("sugar", "0.2"); // used, but in no recipe
  await ing("pepper", "1"); // nothing happened to it: not listed

  const bread = await id("INSERT INTO menu_items (business_id, name, price) VALUES ($1, 'Bread', 50) RETURNING id", [a]);
  await pool.query("INSERT INTO recipes (business_id, menu_item_id, ingredient_id, manual_qty) VALUES ($1, $2, $3, 100)", [a, bread, flour]);
  const upload = await id(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 'test.csv', '2026-11-02', '2026-11-05', 'imported') RETURNING id`, [a, w.ownerA.id]);
  for (const [day, qty] of [["2026-11-02", 5], ["2026-11-03", 3], ["2026-11-05", 2]] as const) {
    await pool.query("INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, 50)",
      [a, bread, upload, day, qty]);
  }

  await count(flour, "2026-11-01", 1000);
  await adjust(flour, "2026-11-02", -50, "discard");
  await adjust(flour, "2026-11-02", -30, "correction"); // never added
  await count(flour, "2026-11-02", 400);
  await adjust(flour, "2026-11-04", -20, "loss");
  await count(flour, "2026-11-04", 200);
  await count(flour, "2026-11-05", 20);
  await adjust(flour, "2026-11-10", -99, "discard"); // after the period

  await adjust(salt, "2026-11-02", -5, "loss");
  await count(sugar, "2026-11-01", 100);
  await count(sugar, "2026-11-02", 90);

  // Business B threw something away in the same days: never in A's report.
  await pool.query("INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ($1, -500, 'discard', '2026-11-02')",
    [w.ingredientB]);
});

afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

const line = (lines: WasteLine[], name: string) => lines.find((l) => l.ingredient === name);

describe("waste report", () => {
  it("counts waste: thrown away and lost, inside the period only, never corrections", async () => {
    const r = await getWasteReport(a, period);
    expect(line(r.lines, "flour")).toMatchObject({
      thrown_away: "50.000", lost: "20.000", thrown_cost: "5.00", lost_cost: "2.00", waste_cost: "7.00",
    });
  });

  it("compares expected and actual use on the counted days only", async () => {
    // the 3 Nov sale (300 g) has no usage row, so it must not be expected
    expect(line((await getWasteReport(a, period)).lines, "flour")).toMatchObject({
      usage_days: 2, expected: "700.000", actual: "730.000",
      difference: "30.000", difference_percent: "4.3", difference_cost: "3.00",
    });
  });

  it("shows use without any recipe as all over-use, with no percentage", async () => {
    expect(line((await getWasteReport(a, period)).lines, "sugar")).toMatchObject({
      usage_days: 1, expected: "0", actual: "10.000", difference: "10.000", difference_percent: null, difference_cost: "2.00",
    });
  });

  it("gives no baht for an ingredient without a cost, and names it", async () => {
    const r = await getWasteReport(a, period);
    expect(line(r.lines, "salt")).toMatchObject({
      has_cost: false, lost: "5.000", thrown_cost: null, lost_cost: null, waste_cost: null, usage_days: 0, expected: null,
    });
    expect(r.missing_cost).toEqual(["salt"]);
  });

  it("keeps the two totals apart, and adds up exactly the rows shown", async () => {
    const r = await getWasteReport(a, period);
    expect(r.waste_total).toBe("7.00"); // flour only: salt has no cost
    expect(r.over_use_total).toBe("5.00"); // flour 3.00 + sugar 2.00
  });

  it("lists only ingredients with something to report, of this business only", async () => {
    expect((await getWasteReport(a, period)).lines.map((l) => l.ingredient)).toEqual(["flour", "salt", "sugar"]);
  });

  it("is empty, with totals of 0, for a period with nothing in it", async () => {
    expect(await getWasteReport(a, { from: "2026-12-01", to: "2026-12-07", days: 7 })).toEqual({
      lines: [], waste_total: "0", over_use_total: "0", missing_cost: [],
    });
  });
});
