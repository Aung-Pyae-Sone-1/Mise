import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../lib/db";
import { parsePeriodDays } from "../lib/period";
import { getDishPeriod, getMenuItemCost, listMenuCosts } from "../lib/queries/costs";
import { reportPeriod, type Period } from "../lib/queries/periods";
import { createWorld, removeBusinesses, type World } from "./helpers/world";

// Cost and margin per dish: the view v_menu_item_cost (migration 017), the report
// period, and what one dish sold and used in a period. Every number below is
// worked out by hand in the comments.

let w: World;
let a: number;
let empty: number; // a business with no sales at all
const dish: Record<string, number> = {};

beforeAll(async () => {
  w = await createWorld("menucost");
  a = w.ownerA.businessId;
  const id = async (sql: string, params: unknown[]) => (await pool.query(sql, params)).rows[0].id as number;
  const ing = (name: string, unit: string, cost: string | null) =>
    id("INSERT INTO ingredients (business_id, name, unit, cost_per_unit) VALUES ($1, $2, $3, $4) RETURNING id", [a, name, unit, cost]);
  const menu = async (name: string, price: string) =>
    (dish[name] = await id("INSERT INTO menu_items (business_id, name, price) VALUES ($1, $2, $3) RETURNING id", [a, name, price]));
  const line = (menuItem: number, ingredient: number, manual: string | null, learned: string | null) =>
    pool.query("INSERT INTO recipes (business_id, menu_item_id, ingredient_id, manual_qty, learned_qty) VALUES ($1, $2, $3, $4, $5)",
      [a, menuItem, ingredient, manual, learned]);

  const bacon = await ing("bacon", "g", "0.5");
  const pasta = await ing("pasta", "g", "0.1");
  const oil = await ing("oil", "ml", "0.2");
  const salt = await ing("salt", "g", null); // no cost set

  // recipe 60x0.5 + 100x0.1 = 40.00; real 72x0.5 + 100x0.1 + 5x0.2 = 47.00
  await line(await menu("Carbonara", "400"), bacon, "60", "72");
  await line(dish.Carbonara, pasta, "100", null); // not learned: the typed amount counts
  await line(dish.Carbonara, oil, null, "5"); // learned only: in the real cost, not the recipe
  await line(await menu("Salty", "100"), salt, "2", null);
  await line(dish.Salty, pasta, "50", null);
  await menu("Empty", "0"); // no recipe at all
  await line(await menu("Learned only", "50"), oil, null, "10"); // real 2.00, no recipe cost
  await line(await menu("Free", "0"), pasta, "10", null); // real 1.00 at a price of 0
  await line(await menu("Lean", "100"), pasta, "100", "90"); // the kitchen uses LESS

  const upload = await id(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 'test.csv', '2026-11-20', '2026-11-28', 'imported') RETURNING id`, [a, w.ownerA.id]);
  const sale = (menuItem: number, day: string, qty: number, price: string) =>
    pool.query("INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, $6)",
      [a, menuItem, upload, day, qty, price]);
  await sale(dish.Carbonara, "2026-11-20", 3, "400"); // only in the 28-day period
  await sale(dish.Carbonara, "2026-11-25", 2, "380"); // sold at an older price
  await sale(dish.Carbonara, "2026-11-28", 5, "400"); // the last day with sales
  await sale(dish.Salty, "2026-11-28", 1, "100");
  await sale(dish.Lean, "2026-11-28", 1, "100");

  // Business B sold later (30 Nov). That must never move A's period.
  const uploadB = await id(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 'b.csv', '2026-11-30', '2026-11-30', 'imported') RETURNING id`, [w.ownerB.businessId, w.ownerB.id]);
  await pool.query("INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, '2026-11-30', 9, 100)",
    [w.ownerB.businessId, w.menuItemB, uploadB]);

  empty = (await pool.query("INSERT INTO businesses (name) VALUES ($1) RETURNING id", [`Empty ${Date.now()}`])).rows[0].id;
});

afterAll(async () => {
  await removeBusinesses([empty]);
  await w.cleanup();
  await pool.end();
});

describe("v_menu_item_cost", () => {
  it("gives the recipe cost, the real cost (learned where found) and the margin", async () => {
    expect(await getMenuItemCost(a, dish.Carbonara)).toEqual({
      menu_item_id: dish.Carbonara, price: "400.00", recipe_lines: 3, missing_cost: [],
      recipe_cost: "40.00", real_cost: "47.00",
      margin: "353.00", margin_percent: "88.3", // 353 / 400 = 88.25%, rounded half up
    });
  });

  it("gives no costs at all when an ingredient has no cost, and names it", async () => {
    expect(await getMenuItemCost(a, dish.Salty)).toMatchObject({
      missing_cost: ["salt"], recipe_cost: null, real_cost: null, margin: null, margin_percent: null,
    });
  });

  it("gives no costs for a dish without a recipe", async () => {
    expect(await getMenuItemCost(a, dish.Empty)).toMatchObject({
      recipe_lines: 0, missing_cost: [], recipe_cost: null, real_cost: null, margin: null, margin_percent: null,
    });
  });

  it("has a real cost but no recipe cost when nothing is typed in", async () => {
    expect(await getMenuItemCost(a, dish["Learned only"])).toMatchObject({
      recipe_cost: null, real_cost: "2.00", margin: "48.00", margin_percent: "96.0",
    });
  });

  it("gives a margin but no percentage at a price of 0", async () => {
    expect(await getMenuItemCost(a, dish.Free)).toMatchObject({ real_cost: "1.00", margin: "-1.00", margin_percent: null });
  });

  it("lists every dish of the business, and never another business's", async () => {
    const costs = await listMenuCosts(a);
    expect([...costs.keys()].sort((x, y) => x - y)).toEqual(Object.values(dish).sort((x, y) => x - y));
    expect(costs.has(w.menuItemB)).toBe(false);
    expect(await getMenuItemCost(a, w.menuItemB)).toBeNull();
  });
});

describe("report period", () => {
  it("ends on the last day with sales, counting that day", async () => {
    expect(await reportPeriod(a, 7)).toEqual({ from: "2026-11-22", to: "2026-11-28", days: 7 });
    expect(await reportPeriod(a, 28)).toEqual({ from: "2026-11-01", to: "2026-11-28", days: 28 });
  });

  it("is null for a business without sales", async () => {
    expect(await reportPeriod(empty, 7)).toBeNull();
  });

  it("only accepts 7 or 28 days from the address bar", () => {
    expect(parsePeriodDays("28")).toBe(28);
    for (const v of [undefined, "7", "30", "abc", "28 ", ["28", "7"]]) expect(parsePeriodDays(v)).toBe(7);
  });
});

describe("one dish in a period", () => {
  const period = async (days: 7 | 28) => (await reportPeriod(a, days)) as Period;

  it("counts servings and sales at the price of the day, only inside the period", async () => {
    // 7 days: 2 x 380 + 5 x 400 = 2,760; 28 days adds 3 x 400 = 3,960
    expect(await getDishPeriod(a, dish.Carbonara, await period(7))).toMatchObject({ servings: 7, sales: "2760.00" });
    expect(await getDishPeriod(a, dish.Carbonara, await period(28))).toMatchObject({ servings: 10, sales: "3960.00" });
  });

  it("prices the over-use: servings x (real cost - recipe cost)", async () => {
    expect((await getDishPeriod(a, dish.Carbonara, await period(7)))?.over_use_cost).toBe("49.00"); // 7 x 7.00
    expect((await getDishPeriod(a, dish.Lean, await period(7)))?.over_use_cost).toBe("-1.00"); // 1 x (90 - 100) x 0.1
    expect((await getDishPeriod(a, dish.Salty, await period(7)))?.over_use_cost).toBeNull(); // salt has no cost
  });

  it("estimates what was used: servings x the real amount per serving, in whole units", async () => {
    expect((await getDishPeriod(a, dish.Carbonara, await period(7)))?.used.map((u) => [u.ingredient, u.unit, u.qty])).toEqual([
      ["bacon", "g", "504"], // 7 x 72 (learned)
      ["oil", "ml", "35"], // 7 x 5 (learned only)
      ["pasta", "g", "700"], // 7 x 100 (typed in)
    ]);
  });

  it("is zero for a dish that sold nothing in the period", async () => {
    expect(await getDishPeriod(a, dish.Empty, await period(7))).toEqual({ servings: 0, sales: "0", over_use_cost: null, used: [] });
  });

  it("is null for another business's dish", async () => {
    expect(await getDishPeriod(a, w.menuItemB, await period(7))).toBeNull();
  });
});
