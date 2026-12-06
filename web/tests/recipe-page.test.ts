import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// What the dish page and the menu list read: the difference per recipe line, the
// "uses more" mark (the same rule as the home page), and line counts per dish.
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { OVER_RECIPE_LIMIT_PERCENT as LIMIT, recipeLineCounts } from "../lib/queries/menu";
import * as recipe from "../app/api/menu-items/[id]/recipe/route";
import { call } from "./helpers/call";
import { createWorld, type World } from "./helpers/world";

let w: World;
let pasta: number;

beforeAll(async () => {
  w = await createWorld("recipepage");
  const a = w.ownerA.businessId;
  const add = async (sql: string, params: unknown[]) => (await pool.query(sql, params)).rows[0]?.id as number;
  pasta = await add("INSERT INTO menu_items (business_id, name, price) VALUES ($1, 'Pasta', 100) RETURNING id", [a]);
  const ing = (name: string) => add("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, $2, 'g') RETURNING id", [a, name]);
  const line = (i: number, manual: string | null, learned: string | null) =>
    pool.query("INSERT INTO recipes (business_id, menu_item_id, ingredient_id, manual_qty, learned_qty) VALUES ($1, $2, $3, $4, $5)", [a, pasta, i, manual, learned]);
  await line(await ing("bacon"), "60", (60 * (1 + (LIMIT + 8) / 100)).toFixed(3)); // over the limit
  await line(await ing("cheese"), "100", String(100 + LIMIT)); // exactly the limit
  await line(await ing("pepper"), "10", "9"); // uses less
  await line(await ing("oil"), null, "5"); // learned only
});
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("recipe for the dish page", () => {
  it("gives the difference, and marks only lines MORE than the limit over", async () => {
    session.current = { user: { id: String(w.staffA.id) } };
    const lines = (await call(recipe.GET, "GET", { id: String(pasta) })).json.recipe;
    expect(lines.map((l: { ingredient: string; diff_percent: string | null; over_recipe: boolean }) => [l.ingredient, l.diff_percent, l.over_recipe])).toEqual([
      ["bacon", (LIMIT + 8).toFixed(1), true],
      ["cheese", LIMIT.toFixed(1), false], // shown, but not marked
      ["oil", null, false], // nothing to compare
      ["pepper", "-10.0", false],
    ]);
  });

  it("counts typed-in and learned lines per dish in one query", async () => {
    expect((await recipeLineCounts(w.ownerA.businessId)).get(pasta)).toEqual({ manual: 3, learned: 4 });
  });
});
