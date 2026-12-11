import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The change history: which changes write audit rows (in the same transaction
// as the change), and how the page reads them (newest first, keyset paging,
// one business only).

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { CHANGES_PER_PAGE, listChanges } from "../lib/queries/audit";
import { updateIngredient } from "../lib/queries/ingredients";
import { deleteUpload, importSales } from "../lib/queries/uploads";
import * as menuItem from "../app/api/menu-items/[id]/route";
import { call } from "./helpers/call";
import { dish, sellOn } from "./helpers/sales";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
let a: number;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};
const history = async (entity: string, entityId: number) =>
  (await pool.query(
    "SELECT user_id, field, old_value, new_value FROM audit_log WHERE business_id = $1 AND entity = $2 AND entity_id = $3 ORDER BY id",
    [a, entity, entityId],
  )).rows;

beforeAll(async () => {
  w = await createWorld("audit");
  a = w.ownerA.businessId;
});
beforeEach(async () => {
  await pool.query("DELETE FROM audit_log WHERE business_id IN ($1, $2)", [a, w.ownerB.businessId]);
});
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("what writes a history row", () => {
  it("an ingredient: one row per field that really changed, with who did it", async () => {
    const id = (await pool.query(
      "INSERT INTO ingredients (business_id, name, unit, cost_per_unit, min_level, max_level) VALUES ($1, 'pancetta', 'g', 0.35, 1000, 5000) RETURNING id",
      [a],
    )).rows[0].id;
    await updateIngredient(a, w.staffA.id, id, { name: "smoked pancetta", cost_per_unit: "0.42", min_level: "1500", max_level: null, active: false });
    expect(await history("ingredient", id)).toEqual([
      { user_id: w.staffA.id, field: "name", old_value: "pancetta", new_value: "smoked pancetta" },
      { user_id: w.staffA.id, field: "cost_per_unit", old_value: "0.3500", new_value: "0.4200" },
      { user_id: w.staffA.id, field: "min_level", old_value: "1000.000", new_value: "1500.000" },
      { user_id: w.staffA.id, field: "max_level", old_value: "5000.000", new_value: null },
      { user_id: w.staffA.id, field: "active", old_value: "true", new_value: "false" },
    ]);

    // The same values typed differently are stored the same, so nothing is logged.
    await updateIngredient(a, w.ownerA.id, id, { cost_per_unit: "0.4200", min_level: "1500.0", max_level: null });
    expect(await history("ingredient", id)).toHaveLength(5);
  });

  it("a dish: name, price and on/off, by the owner through the API", async () => {
    const id = await dish(a, "Carbonara", 400);
    as(w.ownerA);
    await call(menuItem.PATCH, "PATCH", { id: String(id) }, { price: 420, active: false });
    await call(menuItem.PATCH, "PATCH", { id: String(id) }, { price: "420.00" }); // the same price
    expect(await history("menu_item", id)).toEqual([
      { user_id: w.ownerA.id, field: "price", old_value: "400.00", new_value: "420.00" },
      { user_id: w.ownerA.id, field: "active", old_value: "true", new_value: "false" },
    ]);
  });

  it("nothing at all when staff are refused", async () => {
    const id = await dish(a, "Refused", 100);
    as(w.staffA);
    expect((await call(menuItem.PATCH, "PATCH", { id: String(id) }, { price: 1 })).status).toBe(403);
    expect(await history("menu_item", id)).toEqual([]);
  });

  it("a replaced and a deleted upload, described in words because the row may be gone", async () => {
    const carbonara = await dish(a, "Upload Dish", 400);
    const row = (date: string, quantity: number) => ({ row: 2, date, name: "Upload Dish", quantity, price: null });
    const up = await importSales(a, w.ownerA.id, "first.csv", [row("2026-03-10", 3)], [carbonara]);
    expect(await history("upload", up.id)).toEqual([]); // a new upload is not a change

    await importSales(a, w.ownerA.id, "fixed.csv", [row("2026-03-10", 1), row("2026-03-11", 4)], [carbonara, carbonara], up.id);
    await deleteUpload(a, w.ownerA.id, up.id);
    expect(await history("upload", up.id)).toEqual([
      { user_id: w.ownerA.id, field: "replaced", old_value: "first.csv: 2026-03-10, 3 servings",
        new_value: "fixed.csv: 2026-03-10 to 2026-03-11, 5 servings" },
      { user_id: w.ownerA.id, field: "deleted", old_value: "fixed.csv: 2026-03-10 to 2026-03-11, 5 servings", new_value: null },
    ]);
  });

  it("no row when the change itself fails: both are in one transaction", async () => {
    const off = await dish(a, "Off Dish", 100, false);
    const up = await sellOn(a, w.ownerA.id, "2026-03-12", {});
    await expect(importSales(a, w.ownerA.id, "bad.csv",
      [{ row: 2, date: "2026-03-12", name: "Off Dish", quantity: 1, price: null }], [off], up)).rejects.toThrow(/menu changed/);
    expect(await history("upload", up)).toEqual([]);
  });
});

describe("listChanges", () => {
  it("shows the newest first, with who, the item's name today and its unit", async () => {
    const id = (await pool.query("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'basil', 'g') RETURNING id", [a])).rows[0].id;
    await updateIngredient(a, w.staffA.id, id, { min_level: "200" });
    await updateIngredient(a, w.ownerA.id, id, { name: "thai basil" });
    const { rows, more } = await listChanges(a, null);
    expect(more).toBe(false);
    expect(rows.map((r) => [r.field, r.user_role, r.entity_name, r.unit])).toEqual([
      ["name", "owner", "thai basil", "g"],
      ["min_level", "staff", "thai basil", "g"],
    ]);
  });

  it("pages through every row exactly once, also when many share the same time", async () => {
    // 120 rows from ONE statement: they all have the same `at`, so only id can order them.
    await pool.query(
      `INSERT INTO audit_log (business_id, user_id, entity, entity_id, field, old_value, new_value)
       SELECT $1, $2, 'menu_item', n, 'price', '1', '2' FROM generate_series(1, 120) AS n`,
      [a, w.ownerA.id],
    );
    const seen: number[] = [];
    let before: number | null = null;
    let pages = 0;
    for (;;) {
      const page = await listChanges(a, before);
      pages++;
      seen.push(...page.rows.map((r) => r.id));
      if (!page.more) break;
      expect(page.rows).toHaveLength(CHANGES_PER_PAGE);
      before = page.rows.at(-1)!.id;
    }
    expect(pages).toBe(3); // 50 + 50 + 20
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120); // none twice
    expect(seen).toEqual([...seen].sort((x, y) => y - x)); // newest first
  });

  it("never shows another business's rows, not even through its row ids", async () => {
    // A's change first, then B's: B's row is NEWER, so if B's id were accepted
    // as a cursor, A's older row would show up after it.
    await updateIngredient(a, w.ownerA.id,
      (await pool.query("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'sage', 'g') RETURNING id", [a])).rows[0].id,
      { min_level: "10" });
    await new Promise((resolve) => setTimeout(resolve, 5)); // a later time, so the order cannot tie
    await pool.query(
      `INSERT INTO audit_log (business_id, user_id, entity, entity_id, field, old_value, new_value)
       VALUES ($1, $2, 'menu_item', $3, 'price', '100.00', '1.00')`,
      [w.ownerB.businessId, w.ownerB.id, w.menuItemB],
    );
    const bRow = (await pool.query("SELECT id FROM audit_log WHERE business_id = $1", [w.ownerB.businessId])).rows[0].id;
    const mine = await listChanges(a, null);
    expect(mine.rows.every((r) => r.entity !== "menu_item" || r.entity_id !== w.menuItemB)).toBe(true);
    expect(mine.rows).toHaveLength(1);
    expect(await listChanges(a, bRow)).toEqual({ rows: [], more: false }); // B's id as the cursor: an empty page
  });
});
