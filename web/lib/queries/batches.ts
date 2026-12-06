import { pool } from "@/lib/db";

export type Batch = {
  id: number;
  ingredient_id: number;
  qty_received: string;
  qty_remaining: string;
  unit_cost: string | null;
  received_at: string;
  expires_at: string | null;
  source: "delivery" | "correction"; // a correction batch comes from a stock count higher than the records
};

const COLUMNS = `b.id, b.ingredient_id, b.qty_received, b.qty_remaining, b.unit_cost, b.received_at, b.expires_at, b.source`;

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
// Only a DELIVERY can be undone. A correction batch belongs to a stock count:
// deleting it would silently undo the correction while its adjustment row stays.
export async function deleteBatch(businessId: number, batchId: number, today: string) {
  const { rows } = await pool.query<{ received_at: string; untouched: boolean; source: Batch["source"] }>(
    `SELECT b.received_at, b.qty_remaining = b.qty_received AS untouched, b.source
       FROM ingredient_batches b JOIN ingredients i ON i.id = b.ingredient_id
      WHERE b.id = $1 AND i.business_id = $2`,
    [batchId, businessId],
  );
  const batch = rows[0];
  if (!batch) return "not_found" as const;
  if (batch.source !== "delivery" || !batch.untouched || batch.received_at !== today) return "locked" as const;

  // Check again inside the DELETE, in case stock was used since the SELECT.
  const deleted = await pool.query(
    `DELETE FROM ingredient_batches
      WHERE id = $1 AND source = 'delivery' AND qty_remaining = qty_received AND received_at = $2`,
    [batchId, today],
  );
  return deleted.rowCount === 1 ? ("deleted" as const) : ("locked" as const);
}

export type ExpiringBatch = {
  batch_id: number;
  ingredient_id: number;
  name: string;
  unit: "g" | "ml" | "pcs";
  qty_remaining: string;
  expires_at: string;
  days_left: number; // 0 = expires today (still usable today), 7 = in a week
};

// The 7-day expiry list: batches with stock left that expire from today up to 7
// days ahead, first to expire first. Expired batches are not listed: they no
// longer count as stock (and are written off at the next count). Batches of
// switched-off ingredients are left out too.
// date - date in Postgres is a whole number of days, so days_left needs no maths here.
export async function listExpiringBatches(businessId: number, today: string): Promise<ExpiringBatch[]> {
  const { rows } = await pool.query<ExpiringBatch>(
    `SELECT b.id AS batch_id, i.id AS ingredient_id, i.name, i.unit,
            b.qty_remaining, b.expires_at, b.expires_at - $2::date AS days_left
       FROM ingredient_batches b
       JOIN ingredients i ON i.id = b.ingredient_id
      WHERE i.business_id = $1
        AND i.active
        AND b.qty_remaining > 0
        AND b.expires_at BETWEEN $2::date AND $2::date + 7
      ORDER BY b.expires_at, i.name, b.id`,
    [businessId, today],
  );
  return rows;
}
