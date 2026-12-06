import { pool, withTransaction } from "@/lib/db";

export type Ingredient = {
  id: number;
  name: string;
  unit: "g" | "ml" | "pcs";
  cost_per_unit: string | null;
  min_level: string | null;
  max_level: string | null;
  active: boolean;
  updated_at: string;
};

// Every query takes businessId and filters by it. That is what stops one
// restaurant from reading or changing another's rows by guessing an id.

const COLUMNS = `id, name, unit, cost_per_unit, min_level, max_level, active, updated_at`;

// stock = what is left in batches that have not expired by `today` (the business day).
// next_expiry = the soonest expiry date among batches still in stock (null: none expires).
export async function listIngredients(businessId: number, today: string) {
  const { rows } = await pool.query<Ingredient & { stock: string; next_expiry: string | null; next_expiry_days: number | null }>(
    `SELECT i.id, i.name, i.unit, i.cost_per_unit, i.min_level, i.max_level, i.active, i.updated_at,
            COALESCE(sum(b.qty_remaining) FILTER (WHERE b.expires_at IS NULL OR b.expires_at >= $2), 0) AS stock,
            min(b.expires_at) FILTER (WHERE b.qty_remaining > 0 AND b.expires_at >= $2) AS next_expiry,
            min(b.expires_at) FILTER (WHERE b.qty_remaining > 0 AND b.expires_at >= $2) - $2::date AS next_expiry_days
       FROM ingredients i
       LEFT JOIN ingredient_batches b ON b.ingredient_id = i.id
      WHERE i.business_id = $1
      GROUP BY i.id
      ORDER BY i.active DESC, i.name`,
    [businessId, today],
  );
  return rows;
}

export async function getIngredient(businessId: number, id: number) {
  const { rows } = await pool.query<Ingredient>(
    `SELECT ${COLUMNS} FROM ingredients WHERE id = $1 AND business_id = $2`,
    [id, businessId],
  );
  return rows[0] ?? null;
}

export type IngredientInput = {
  name: string;
  unit: "g" | "ml" | "pcs";
  cost_per_unit?: string | null;
  min_level?: string | null;
  max_level?: string | null;
};

export async function createIngredient(businessId: number, userId: number, input: IngredientInput) {
  const { rows } = await pool.query<Ingredient>(
    `INSERT INTO ingredients (business_id, name, unit, cost_per_unit, min_level, max_level, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${COLUMNS}`,
    [businessId, input.name, input.unit, input.cost_per_unit ?? null, input.min_level ?? null,
     input.max_level ?? null, userId],
  );
  return rows[0];
}

export type IngredientPatch = Partial<{
  name: string;
  cost_per_unit: string | null;
  min_level: string | null;
  max_level: string | null;
  active: boolean;
}>;

// Read the row (locked), merge the change, write it back. A cost change also
// writes an audit_log row, in the same transaction: both are saved, or neither.
export async function updateIngredient(businessId: number, userId: number, id: number, patch: IngredientPatch) {
  return withTransaction(async (db) => {
    const { rows } = await db.query<Ingredient>(
      `SELECT ${COLUMNS} FROM ingredients WHERE id = $1 AND business_id = $2 FOR UPDATE`,
      [id, businessId],
    );
    const current = rows[0];
    if (!current) return null;

    const next = { ...current, ...patch };
    const updated = await db.query<Ingredient>(
      `UPDATE ingredients
          SET name = $3, cost_per_unit = $4, min_level = $5, max_level = $6, active = $7,
              updated_by = $8, updated_at = now()
        WHERE id = $1 AND business_id = $2
        RETURNING ${COLUMNS}`,
      [id, businessId, next.name, next.cost_per_unit, next.min_level, next.max_level, next.active, userId],
    );
    const after = updated.rows[0];

    // Compare as numbers: "1.1" and "1.1000" are the same cost.
    const costChanged =
      (current.cost_per_unit === null) !== (after.cost_per_unit === null) ||
      (current.cost_per_unit !== null && Number(current.cost_per_unit) !== Number(after.cost_per_unit));
    if (costChanged) {
      await db.query(
        `INSERT INTO audit_log (business_id, user_id, entity, entity_id, field, old_value, new_value)
         VALUES ($1, $2, 'ingredient', $3, 'cost_per_unit', $4, $5)`,
        [businessId, userId, id, current.cost_per_unit, after.cost_per_unit],
      );
    }
    return after;
  });
}
