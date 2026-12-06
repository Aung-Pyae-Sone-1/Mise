import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// DELETE /api/batches/[id] must never remove a CORRECTION batch: it belongs to a
// stock count, and deleting it would silently undo that count's correction.
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import * as batch from "../app/api/batches/[id]/route";
import { call } from "./helpers/call";
import { createWorld, type World } from "./helpers/world";

let w: World;

beforeAll(async () => {
  w = await createWorld("batchdel");
});
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("DELETE /api/batches/[id]", () => {
  it("never deletes a correction batch, even an untouched one from today", async () => {
    session.current = { user: { id: String(w.ownerA.id) } };
    const { rows: ing } = await pool.query(
      "INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'flour', 'g') RETURNING id",
      [w.ownerA.businessId],
    );
    // A correction batch is made by a stock count that is higher than the records.
    const { rows } = await pool.query(
      `INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, source)
       VALUES ($1, 5, 5, business_day($2, now()), 'correction') RETURNING id`,
      [ing[0].id, w.ownerA.businessId],
    );
    expect((await call(batch.DELETE, "DELETE", { id: String(rows[0].id) })).status).toBe(409);
    expect((await pool.query("SELECT 1 FROM ingredient_batches WHERE id = $1", [rows[0].id])).rowCount).toBe(1);
  });
});
