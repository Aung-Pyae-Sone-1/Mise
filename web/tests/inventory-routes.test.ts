import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Replace Auth.js with a fake that returns whoever we say is logged in.
// Everything after that is real: role checks, validation, SQL, the database.
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { currentBusinessDay } from "../lib/queries/business";
import * as ingredients from "../app/api/ingredients/route";
import * as ingredient from "../app/api/ingredients/[id]/route";
import * as batches from "../app/api/ingredients/[id]/batches/route";
import * as batch from "../app/api/batches/[id]/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

beforeAll(async () => {
  w = await createWorld("inv");
});
beforeEach(() => as(null));
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

async function newIngredient(body: Record<string, unknown> = {}) {
  as(w.staffA);
  const r = await call(ingredients.POST, "POST", {}, { name: `Item ${Math.random()}`, unit: "g", ...body });
  expect(r.status).toBe(201);
  return r.json.ingredient;
}

describe("ingredients", () => {
  it("refuses everyone who is not logged in", async () => {
    expect((await call(ingredients.GET, "GET")).status).toBe(401);
    expect((await call(ingredients.POST, "POST", {}, { name: "X", unit: "g" })).status).toBe(401);
  });

  it("lets staff add one, and keeps amounts as exact text", async () => {
    const created = await newIngredient({ cost_per_unit: 0.1, min_level: "500", max_level: "2500.5" });
    expect(created).toMatchObject({ unit: "g", cost_per_unit: "0.1000", min_level: "500.000", max_level: "2500.500", active: true });
  });

  it("stores the name in lower case, so capitals cannot make a second copy", async () => {
    as(w.staffA);
    const name = `Fresh Basil ${Math.random()}`;
    const created = await call(ingredients.POST, "POST", {}, { name, unit: "g" });
    expect(created.json.ingredient.name).toBe(name.toLowerCase());
    expect((await call(ingredients.POST, "POST", {}, { name: name.toUpperCase(), unit: "g" })).status).toBe(409);
    const renamed = await call(ingredient.PATCH, "PATCH", { id: String(created.json.ingredient.id) }, { name: `Sweet Basil ${Math.random()}` });
    expect(renamed.json.ingredient.name).toMatch(/^sweet basil /);
  });

  it("refuses a duplicate name with 409", async () => {
    const first = await newIngredient();
    as(w.staffA);
    expect((await call(ingredients.POST, "POST", {}, { name: first.name, unit: "g" })).status).toBe(409);
  });

  it("refuses bad input with 400 and says which field is wrong", async () => {
    as(w.staffA);
    const bad = async (body: unknown) => call(ingredients.POST, "POST", {}, body);
    expect((await bad({ name: "Rice", unit: "kg" })).json.details).toHaveProperty("unit");
    expect((await bad({ name: "", unit: "g" })).json.details).toHaveProperty("name");
    expect((await bad({ name: "Rice", unit: "g", cost_per_unit: 0.30000000000000004 })).json.details).toHaveProperty("cost_per_unit");
    expect((await bad({ name: "Rice", unit: "g", cost_per_unit: -1 })).status).toBe(400);
    expect((await bad({ name: "Rice", unit: "g", business_id: w.ownerB.businessId })).status).toBe(400);
    expect((await bad({ name: "Rice", unit: "g", min_level: 900, max_level: 100 })).status).toBe(400);
    expect((await bad("not json")).status).toBe(400);
  });

  it("lists only this business's ingredients", async () => {
    await newIngredient();
    as(w.ownerA);
    const { json } = await call(ingredients.GET, "GET");
    expect(json.ingredients.length).toBeGreaterThan(0);
    expect(json.ingredients.map((i: { id: number }) => i.id)).not.toContain(w.ingredientB);
  });

  it("answers 404 for another business's ingredient, to read or to change", async () => {
    as(w.ownerA);
    const id = String(w.ingredientB);
    expect((await call(ingredient.GET, "GET", { id })).status).toBe(404);
    expect((await call(ingredient.PATCH, "PATCH", { id }, { name: "Mine now" })).status).toBe(404);
    expect((await call(ingredient.GET, "GET", { id: "abc" })).status).toBe(404);
  });

  it("writes a cost change by staff to the audit log", async () => {
    const created = await newIngredient({ cost_per_unit: "1.1" });
    as(w.staffA);
    const r = await call(ingredient.PATCH, "PATCH", { id: String(created.id) }, { cost_per_unit: "1.25" });
    expect(r.json.ingredient.cost_per_unit).toBe("1.2500");
    const { rows } = await pool.query(
      "SELECT user_id, field, old_value, new_value FROM audit_log WHERE entity = 'ingredient' AND entity_id = $1",
      [created.id],
    );
    expect(rows).toEqual([{ user_id: w.staffA.id, field: "cost_per_unit", old_value: "1.1000", new_value: "1.2500" }]);
  });

  it("logs only the fields that really changed (2 and 2.0000 are the same cost)", async () => {
    const created = await newIngredient({ cost_per_unit: "2" });
    as(w.staffA);
    await call(ingredient.PATCH, "PATCH", { id: String(created.id) }, { cost_per_unit: "2.0000", name: "Renamed " + created.id });
    const { rows } = await pool.query("SELECT field FROM audit_log WHERE entity_id = $1 AND entity = 'ingredient'", [created.id]);
    expect(rows).toEqual([{ field: "name" }]);
  });

  it("does not let the unit change", async () => {
    const created = await newIngredient();
    as(w.ownerA);
    expect((await call(ingredient.PATCH, "PATCH", { id: String(created.id) }, { unit: "ml" })).status).toBe(400);
  });
});

describe("deliveries (batches)", () => {
  it("starts a delivery full, dated today, at the ingredient's cost", async () => {
    const ing = await newIngredient({ cost_per_unit: "0.55" });
    as(w.staffA);
    const r = await call(batches.POST, "POST", { id: String(ing.id) }, { qty_received: 5000, expires_at: "2099-01-01" });
    expect(r.status).toBe(201);
    expect(r.json.batch).toMatchObject({
      qty_received: "5000.000", qty_remaining: "5000.000", unit_cost: "0.5500",
      received_at: await currentBusinessDay(w.ownerA.businessId), expires_at: "2099-01-01",
    });
  });

  it("counts only batches that have not expired as stock", async () => {
    const ing = await newIngredient();
    as(w.staffA);
    await call(batches.POST, "POST", { id: String(ing.id) }, { qty_received: 100, received_at: "2026-01-01", expires_at: "2026-01-02" });
    await call(batches.POST, "POST", { id: String(ing.id) }, { qty_received: 40 });
    const { json } = await call(ingredients.GET, "GET");
    expect(json.ingredients.find((i: { id: number }) => i.id === ing.id).stock).toBe("40.000");
  });

  it("refuses impossible deliveries", async () => {
    const ing = await newIngredient();
    as(w.staffA);
    const post = (body: unknown) => call(batches.POST, "POST", { id: String(ing.id) }, body);
    expect((await post({ qty_received: 0 })).status).toBe(400);
    expect((await post({ qty_received: 10, received_at: "2999-01-01" })).json.details).toHaveProperty("received_at");
    expect((await post({ qty_received: 10, received_at: "2026-02-30" })).status).toBe(400);
    expect((await post({ qty_received: 10, received_at: "2026-11-10", expires_at: "2026-11-01" })).status).toBe(400);
  });

  it("refuses deliveries to another business's or a deactivated ingredient", async () => {
    const ing = await newIngredient();
    as(w.ownerA);
    expect((await call(batches.POST, "POST", { id: String(w.ingredientB) }, { qty_received: 10 })).status).toBe(404);
    expect((await call(batches.GET, "GET", { id: String(w.ingredientB) })).status).toBe(404);
    await call(ingredient.PATCH, "PATCH", { id: String(ing.id) }, { active: false });
    expect((await call(batches.POST, "POST", { id: String(ing.id) }, { qty_received: 10 })).status).toBe(404);
  });

  it("lets a mistaken delivery from today be deleted, but not a used or older one", async () => {
    const ing = await newIngredient();
    as(w.staffA);
    const post = async (body: unknown) => (await call(batches.POST, "POST", { id: String(ing.id) }, body)).json.batch.id;
    const fresh = await post({ qty_received: 10 });
    const used = await post({ qty_received: 10 });
    const old = await post({ qty_received: 10, received_at: "2026-01-01" });
    await pool.query("UPDATE ingredient_batches SET qty_remaining = 4 WHERE id = $1", [used]);

    expect((await call(batch.DELETE, "DELETE", { id: String(fresh) })).status).toBe(204);
    expect((await call(batch.DELETE, "DELETE", { id: String(fresh) })).status).toBe(404);
    expect((await call(batch.DELETE, "DELETE", { id: String(used) })).status).toBe(409);
    expect((await call(batch.DELETE, "DELETE", { id: String(old) })).status).toBe(409);
  });

  it("does not let another business delete a delivery", async () => {
    const ing = await newIngredient();
    as(w.staffA);
    const id = (await call(batches.POST, "POST", { id: String(ing.id) }, { qty_received: 10 })).json.batch.id;
    as(w.ownerB);
    expect((await call(batch.DELETE, "DELETE", { id: String(id) })).status).toBe(404);
  });
});
