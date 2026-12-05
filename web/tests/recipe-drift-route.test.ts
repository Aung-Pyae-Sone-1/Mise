import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/recipe-drift: recipe lines where the kitchen really uses more than
// the recipe says. The amounts below are built from the limit itself, so the
// tests stay right if the limit is ever changed.
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { OVER_RECIPE_LIMIT_PERCENT as LIMIT } from "../lib/queries/menu";
import * as drift from "../app/api/recipe-drift/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

async function dish(businessId: number, name: string, active = true): Promise<number> {
  const { rows } = await pool.query(
    "INSERT INTO menu_items (business_id, name, price, active) VALUES ($1, $2, 100, $3) RETURNING id",
    [businessId, name, active],
  );
  return rows[0].id;
}
async function ingredient(businessId: number, name: string): Promise<number> {
  const { rows } = await pool.query(
    "INSERT INTO ingredients (business_id, name, unit) VALUES ($1, $2, 'g') RETURNING id",
    [businessId, name],
  );
  return rows[0].id;
}
async function line(businessId: number, dishId: number, ingredientId: number, manual: string | null, learned: string | null) {
  await pool.query(
    "INSERT INTO recipes (business_id, menu_item_id, ingredient_id, manual_qty, learned_qty) VALUES ($1, $2, $3, $4, $5)",
    [businessId, dishId, ingredientId, manual, learned],
  );
}

beforeAll(async () => {
  w = await createWorld("drift");
  const a = w.ownerA.businessId;
  const [pasta, steak, old] = [await dish(a, "Pasta"), await dish(a, "Steak"), await dish(a, "Old dish", false)];
  const [bacon, cheese, beef, salt, oil, egg] = [
    await ingredient(a, "Bacon"), await ingredient(a, "Cheese"), await ingredient(a, "Beef"),
    await ingredient(a, "Salt"), await ingredient(a, "Oil"), await ingredient(a, "Egg"),
  ];
  await line(a, pasta, bacon, "60", (60 * (1 + (LIMIT + 8) / 100)).toFixed(3)); // limit + 8%: listed
  await line(a, pasta, cheese, "100", String(100 + LIMIT)); // exactly the limit: NOT listed
  await line(a, steak, beef, "100", (100 + LIMIT + 0.001).toFixed(3)); // just over: listed
  await line(a, steak, salt, "100", "90"); // uses less: not listed
  await line(a, steak, oil, null, "500"); // no recipe amount to compare: not listed
  await line(a, steak, egg, "2", null); // nothing learned: not listed
  await line(a, old, bacon, "10", "50"); // dish taken off the menu: not listed

  await line(w.ownerB.businessId, w.menuItemB, w.ingredientB, "10", "50"); // business B: never shown to A
});
beforeEach(() => as(null));
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("GET /api/recipe-drift", () => {
  it("refuses a visitor who is not logged in", async () => {
    expect((await call(drift.GET, "GET")).status).toBe(401);
  });

  it("lists only lines over the limit, biggest first, with the percent over", async () => {
    as(w.ownerA);
    const r = await call(drift.GET, "GET");
    expect(r.status).toBe(200);
    expect(r.json.limit_percent).toBe(LIMIT);
    expect(r.json.lines.map((l: { dish: string; ingredient: string; over_percent: string }) => [l.dish, l.ingredient, l.over_percent])).toEqual([
      ["Pasta", "Bacon", (LIMIT + 8).toFixed(1)],
      ["Steak", "Beef", LIMIT.toFixed(1)], // 10.001% rounds to 10.0 but is still over
    ]);
  });

  it("gives both amounts as exact text", async () => {
    as(w.staffA); // staff may read it too; the home page decides who sees it
    const beef = (await call(drift.GET, "GET")).json.lines.find((l: { ingredient: string }) => l.ingredient === "Beef");
    expect(beef).toMatchObject({ unit: "g", manual_qty: "100.000", learned_qty: (100 + LIMIT + 0.001).toFixed(3) });
  });

  it("shows each business only its own dishes", async () => {
    as(w.ownerB);
    const r = await call(drift.GET, "GET");
    expect(r.json.lines.map((l: { menu_item_id: number }) => l.menu_item_id)).toEqual([w.menuItemB]);
  });
});
