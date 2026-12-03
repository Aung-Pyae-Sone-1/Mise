import { pool } from "@/lib/db";

export type Batch = {
  id: number;
  ingredient_id: number;
  qty_received: string;
  qty_remaining: string;
  unit_cost: string | null;
  received_at: string;
  expires_at: string | null;
};

const COLUMNS = `b.id, b.ingredient_id, b.qty_received, b.qty_remaining, b.unit_cost, b.received_at, b.expires_at`;

// null means: no such ingredient in this business.
export async function listBatches(businessId: number, ingredientId: number): Promise<Batch[] | null> {
  const owner = await pool.query(`SELECT 1 FROM ingredients WHERE id = $1 AND business_id = $2`, [ingredientId, businessId]);
  if (owner.rowCount === 0) return null;

  const { rows } = await pool.query<Batch>(
    `SELECT ${COLUMNS} FROM ingredient_batches b
      WHERE b.ingredient_id = $1
      ORDER BY b.received_at DESC, b.id DESC
      LIMIT 100`,
    [ingredientId],
  );
  return rows;
}

export type BatchInput = {
  qty_received: string;
  unit_cost?: string;
  received_at: string;
  expires_at?: string | null;
};

// A delivery. It starts full (remaining = received). The INSERT ... SELECT only
// finds the ingredient if it belongs to this business and is active, so no row
// is written otherwise. Without a unit cost, the ingredient's cost is used.
export async function createBatch(businessId: number, ingredientId: number, input: BatchInput) {
  const { rows } = await pool.query<Batch>(
    `INSERT INTO ingredient_batches AS b (ingredient_id, qty_received, qty_remaining, unit_cost, received_at, expires_at)
     SELECT i.id, $3, $3, COALESCE($4, i.cost_per_unit), $5, $6
       FROM ingredients i
      WHERE i.id = $1 AND i.business_id = $2 AND i.active
     RETURNING ${COLUMNS}`,
    [ingredientId, businessId, input.qty_received, input.unit_cost ?? null, input.received_at, input.expires_at ?? null],
  );
  return rows[0] ?? null;
}

// Undo a delivery typed by mistake. Only allowed on the day it was received and
// while nothing has been taken from it; after that the stock history depends on it.
export async function deleteBatch(businessId: number, batchId: number, today: string) {
  const { rows } = await pool.query<{ received_at: string; untouched: boolean }>(
    `SELECT b.received_at, b.qty_remaining = b.qty_received AS untouched
       FROM ingredient_batches b JOIN ingredients i ON i.id = b.ingredient_id
      WHERE b.id = $1 AND i.business_id = $2`,
    [batchId, businessId],
  );
  const batch = rows[0];
  if (!batch) return "not_found" as const;
  if (!batch.untouched || batch.received_at !== today) return "locked" as const;

  // Check again inside the DELETE, in case stock was used since the SELECT.
  const deleted = await pool.query(
    `DELETE FROM ingredient_batches
      WHERE id = $1 AND qty_remaining = qty_received AND received_at = $2`,
    [batchId, today],
  );
  return deleted.rowCount === 1 ? ("deleted" as const) : ("locked" as const);
}
