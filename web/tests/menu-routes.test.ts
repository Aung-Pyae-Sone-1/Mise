import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import * as menuItems from "../app/api/menu-items/route";
import * as menuItem from "../app/api/menu-items/[id]/route";
import * as recipe from "../app/api/menu-items/[id]/recipe/route";
import * as recipeLine from "../app/api/menu-items/[id]/recipe/[ingredientId]/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
let dish: number;
let flour: number;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

beforeAll(async () => {
  w = await createWorld("menu");
  flour = (await pool.query(
    "INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'flour', 'g') RETURNING id", [w.ownerA.businessId],
  )).rows[0].id;
  as(w.ownerA);
  dish = (await call(menuItems.POST, "POST", {}, { name: "Focaccia", price: 150 })).json.menuItem.id;
});
beforeEach(() => as(null));
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("what staff may not do (owner only)", () => {
  it("answers 403 to every menu and recipe change by staff", async () => {
    as(w.staffA);
    const m = String(dish);
    const i = String(flour);
    expect((await call(menuItems.POST, "POST", {}, { name: "Staff special", price: 1 })).status).toBe(403);
    expect((await call(menuItem.PATCH, "PATCH", { id: m }, { price: 1 })).status).toBe(403);
    expect((await call(recipeLine.PUT, "PUT", { id: m, ingredientId: i }, { manual_qty: 5 })).status).toBe(403);
    expect((await call(recipeLine.DELETE, "DELETE", { id: m, ingredientId: i })).status).toBe(403);
  });

  it("still lets staff read the menu and recipes", async () => {
    as(w.staffA);
    expect((await call(menuItems.GET, "GET")).status).toBe(200);
    expect((await call(recipe.GET, "GET", { id: String(dish) })).status).toBe(200);
  });

  it("answers 401 to someone not logged in", async () => {
    expect((await call(menuItems.GET, "GET")).status).toBe(401);
  });
});

describe("menu items", () => {
  it("keeps the price as exact text and refuses a third decimal", async () => {
    as(w.ownerA);
    const r = await call(menuItems.POST, "POST", {}, { name: "Panna cotta", price: "189.5" });
    expect(r.json.menuItem.price).toBe("189.50");
    expect((await call(menuItems.POST, "POST", {}, { name: "Odd", price: "12.345" })).status).toBe(400);
    expect((await call(menuItems.POST, "POST", {}, { name: "Focaccia", price: 1 })).status).toBe(409);
  });

  it("lets the owner change price and switch an item off", async () => {
    as(w.ownerA);
    const r = await call(menuItem.PATCH, "PATCH", { id: String(dish) }, { price: 160, active: false });
    expect(r.json.menuItem).toMatchObject({ price: "160.00", active: false });
    await call(menuItem.PATCH, "PATCH", { id: String(dish) }, { active: true });
  });

  it("hides another business's menu", async () => {
    as(w.ownerA);
    expect((await call(menuItem.GET, "GET", { id: String(w.menuItemB) })).status).toBe(404);
    expect((await call(menuItem.PATCH, "PATCH", { id: String(w.menuItemB) }, { price: 1 })).status).toBe(404);
    const { json } = await call(menuItems.GET, "GET");
    expect(json.menuItems.map((x: { id: number }) => x.id)).not.toContain(w.menuItemB);
  });
});

describe("recipes", () => {
  it("adds a line, then changes it on the second save", async () => {
    as(w.ownerA);
    const p = { id: String(dish), ingredientId: String(flour) };
    expect((await call(recipeLine.PUT, "PUT", p, { manual_qty: 120 })).json.line.manual_qty).toBe("120.000");
    expect((await call(recipeLine.PUT, "PUT", p, { manual_qty: "125.5" })).json.line.manual_qty).toBe("125.500");
    const { json } = await call(recipe.GET, "GET", { id: String(dish) });
    expect(json.recipe).toMatchObject([{ ingredient_id: flour, ingredient: "flour", unit: "g", manual_qty: "125.500", learned_qty: null }]);
  });

  it("refuses a quantity of 0", async () => {
    as(w.ownerA);
    expect((await call(recipeLine.PUT, "PUT", { id: String(dish), ingredientId: String(flour) }, { manual_qty: 0 })).status).toBe(400);
  });

  it("will not mix in another business's ingredient or menu item", async () => {
    as(w.ownerA);
    expect((await call(recipeLine.PUT, "PUT", { id: String(dish), ingredientId: String(w.ingredientB) }, { manual_qty: 5 })).status).toBe(404);
    expect((await call(recipeLine.PUT, "PUT", { id: String(w.menuItemB), ingredientId: String(flour) }, { manual_qty: 5 })).status).toBe(404);
    expect((await call(recipe.GET, "GET", { id: String(w.menuItemB) })).status).toBe(404);
  });

  it("deletes a typed-in line, but keeps a line that recipe learning filled", async () => {
    as(w.ownerA);
    const basil = (await pool.query(
      "INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'basil', 'g') RETURNING id", [w.ownerA.businessId],
    )).rows[0].id;
    const p = { id: String(dish), ingredientId: String(basil) };
    await call(recipeLine.PUT, "PUT", p, { manual_qty: 3 });
    await pool.query("UPDATE recipes SET learned_qty = 3.4 WHERE menu_item_id = $1 AND ingredient_id = $2", [dish, basil]);

    expect((await call(recipeLine.DELETE, "DELETE", p)).status).toBe(204);
    const kept = await pool.query("SELECT manual_qty, learned_qty FROM recipes WHERE menu_item_id = $1 AND ingredient_id = $2", [dish, basil]);
    expect(kept.rows).toEqual([{ manual_qty: null, learned_qty: "3.400" }]);

    const f = { id: String(dish), ingredientId: String(flour) };
    expect((await call(recipeLine.DELETE, "DELETE", f)).status).toBe(204);
    expect((await call(recipeLine.DELETE, "DELETE", f)).status).toBe(404);
  });
});
