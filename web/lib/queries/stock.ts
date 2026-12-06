import type { PoolClient } from "pg";
import { HttpError } from "@/lib/auth/authorize";
import { pool, withTransaction } from "@/lib/db";

// Everything that changes how much stock there is happens here, inside one
// transaction that starts by LOCKING the ingredient row. Two staff counting the
// same ingredient at the same moment therefore take turns instead of mixing
// their changes.

type Locked = { id: number; unit: "g" | "ml" | "pcs"; cost_per_unit: string | null; today: string };

async function lockIngredient(db: PoolClient, businessId: number, ingredientId: number): Promise<Locked> {
  const { rows } = await db.query<Locked>(
    `SELECT id, unit, cost_per_unit, business_day($2, now()) AS today
       FROM ingredients
      WHERE id = $1 AND business_id = $2 AND active
        FOR UPDATE`,
    [ingredientId, businessId],
  );
  if (!rows[0]) throw new HttpError(404, "Not found");
  return rows[0];
}

// Expired stock counts as gone. Each expired batch that still has stock is set
// to 0 and written off as a 'discard', so daily usage never mistakes it for cooking.
// The write-off is dated the day after the batch expired, or the day after the
// ingredient's last count if that is later (older counts may still include it),
// and never later than today.
async function writeOffExpired(db: PoolClient, businessId: number, ingredientId: number, today: string) {
  await db.query(
    `WITH expired AS (
       SELECT id, qty_remaining, expires_at
         FROM ingredient_batches
        WHERE ingredient_id = $1 AND qty_remaining > 0 AND expires_at < $2
     ), emptied AS (
       UPDATE ingredient_batches b SET qty_remaining = 0
         FROM expired e WHERE b.id = e.id
       RETURNING e.qty_remaining, e.expires_at
     ), last_count AS (
       SELECT max(business_day($3, counted_at)) AS day FROM stock_counts WHERE ingredient_id = $1
     )
     INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on, note)
     SELECT $1, -emptied.qty_remaining, 'discard',
            LEAST($2::date, GREATEST(emptied.expires_at + 1, last_count.day + 1)),
            'expired on ' || emptied.expires_at || ', written off automatically'
       FROM emptied, last_count`,
    [ingredientId, today, businessId],
  );
}

async function stockOf(db: PoolClient, ingredientId: number): Promise<string> {
  const { rows } = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(qty_remaining), 0) AS total FROM ingredient_batches WHERE ingredient_id = $1`,
    [ingredientId],
  );
  return rows[0].total;
}

// Takes qty out of the batches, the one that expires first going first
// (no expiry date = last). One statement: a window function gives each batch
// the running total of the batches before it, so each batch knows how much
// of the amount is left for it. Assumes qty <= stock (checked by the callers).
async function takeFirstExpiredFirst(db: PoolClient, ingredientId: number, qty: string) {
  await db.query(
    `WITH ordered AS (
       SELECT id, qty_remaining,
              sum(qty_remaining) OVER (ORDER BY expires_at ASC NULLS LAST, received_at, id) - qty_remaining AS before
         FROM ingredient_batches
        WHERE ingredient_id = $1 AND qty_remaining > 0
     )
     UPDATE ingredient_batches b
        SET qty_remaining = b.qty_remaining - LEAST(o.qty_remaining, $2::numeric - o.before)
       FROM ordered o
      WHERE b.id = o.id AND o.before < $2::numeric`,
    [ingredientId, qty],
  );
}

// How much higher than the records a count may be (plan section 2):
// the larger of 5% of the records, or 50 g/ml (2 pieces).
export function surplusLimit(unit: "g" | "ml" | "pcs", recorded: number): number {
  return Math.max(0.05 * recorded, unit === "pcs" ? 2 : 50);
}

export type CountResult = {
  counted_qty: string;
  recorded_before: string; // what the batches said, after expired stock was written off
  correction: string; // counted - recorded; 0 when they agree
};

export async function recordCount(
  businessId: number,
  userId: number,
  ingredientId: number,
  countedQty: string,
): Promise<CountResult> {
  return withTransaction(async (db) => {
    const ing = await lockIngredient(db, businessId, ingredientId);
    await writeOffExpired(db, businessId, ingredientId, ing.today);
    const recorded = await stockOf(db, ingredientId);

    // Exact decimal arithmetic in SQL, never in JavaScript floats.
    const { rows } = await db.query<{ diff: string; amount: string; sign: number }>(
      `SELECT d AS diff, abs(d) AS amount, sign(d)::int AS sign FROM (SELECT $1::numeric - $2::numeric AS d) x`,
      [countedQty, recorded],
    );
    const { diff, amount, sign } = rows[0];

    if (sign > 0) {
      const limit = surplusLimit(ing.unit, Number(recorded));
      if (Number(diff) > limit) {
        throw new HttpError(409, "The count is higher than the records allow. Was a delivery not entered?", {
          counted_qty: `${diff} ${ing.unit} more than recorded; at most ${limit} is accepted`,
        });
      }
      // The extra stock becomes a small batch of its own, marked as a correction.
      await db.query(
        `INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, unit_cost, received_at, source)
         VALUES ($1, $2, $2, $3, $4, 'correction')`,
        [ingredientId, diff, ing.cost_per_unit, ing.today],
      );
    } else if (sign < 0) {
      await takeFirstExpiredFirst(db, ingredientId, amount);
    }

    if (sign !== 0) {
      await db.query(
        `INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on, created_by, note)
         VALUES ($1, $2, 'correction', $3, $4, 'stock count')`,
        [ingredientId, diff, ing.today, userId],
      );
    }

    await db.query(
      `INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at, counted_by) VALUES ($1, $2, now(), $3)`,
      [ingredientId, countedQty, userId],
    );
    return { counted_qty: countedQty, recorded_before: recorded, correction: sign === 0 ? "0" : diff };
  });
}

export async function recordDiscardOrLoss(
  businessId: number,
  userId: number,
  ingredientId: number,
  input: { reason: "discard" | "loss"; qty: string; note?: string },
) {
  return withTransaction(async (db) => {
    const ing = await lockIngredient(db, businessId, ingredientId);
    await writeOffExpired(db, businessId, ingredientId, ing.today);
    const recorded = await stockOf(db, ingredientId);

    if (Number(input.qty) > Number(recorded)) {
      throw new HttpError(409, "That is more than the stock on record", {
        qty: `only ${recorded} ${ing.unit} on record`,
      });
    }
    await takeFirstExpiredFirst(db, ingredientId, input.qty);
    const { rows } = await db.query(
      `INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on, created_by, note)
       VALUES ($1, -$2::numeric, $3, $4, $5, $6)
       RETURNING id, qty_change, reason, adjusted_on, note`,
      [ingredientId, input.qty, input.reason, ing.today, userId, input.note ?? null],
    );
    return rows[0];
  });
}

// History lists for the inventory screen. null = no such ingredient here.

async function belongs(businessId: number, ingredientId: number) {
  const { rowCount } = await pool.query(`SELECT 1 FROM ingredients WHERE id = $1 AND business_id = $2`, [ingredientId, businessId]);
  return rowCount === 1;
}

export async function listCounts(businessId: number, ingredientId: number) {
  if (!(await belongs(businessId, ingredientId))) return null;
  const { rows } = await pool.query(
    `SELECT c.id, c.counted_qty, c.counted_at, business_day($2, c.counted_at) AS business_day, u.name AS counted_by
       FROM stock_counts c LEFT JOIN users u ON u.id = c.counted_by
      WHERE c.ingredient_id = $1
      ORDER BY c.counted_at DESC
      LIMIT 60`,
    [ingredientId, businessId],
  );
  return rows;
}

export async function listAdjustments(businessId: number, ingredientId: number) {
  if (!(await belongs(businessId, ingredientId))) return null;
  const { rows } = await pool.query(
    `SELECT a.id, a.qty_change, a.reason, a.adjusted_on, a.note, u.name AS created_by
       FROM stock_adjustments a LEFT JOIN users u ON u.id = a.created_by
      WHERE a.ingredient_id = $1
      ORDER BY a.adjusted_on DESC, a.id DESC
      LIMIT 60`,
    [ingredientId],
  );
  return rows;
}

export type CountToday = { ingredient_id: number; counted_qty: string; counted_at: Date; counted_by: string | null };

// The latest count of each ingredient during business day `day`, for the count
// list on the closing page. Same day boundaries as getClosingStatus() (both use
// business_day_start), so the list and the "9 of 15 counted" can never disagree.
// DISTINCT ON keeps the first row per ingredient in the ORDER BY order: the newest.
export async function listCountsOnDay(businessId: number, day: string): Promise<CountToday[]> {
  const { rows } = await pool.query<CountToday>(
    `SELECT DISTINCT ON (c.ingredient_id) c.ingredient_id, c.counted_qty, c.counted_at, u.name AS counted_by
       FROM stock_counts c
       JOIN ingredients i ON i.id = c.ingredient_id AND i.business_id = $1
       LEFT JOIN users u ON u.id = c.counted_by
      WHERE c.counted_at >= business_day_start($1, $2::date)
        AND c.counted_at <  business_day_start($1, $2::date + 1)
      ORDER BY c.ingredient_id, c.counted_at DESC, c.id DESC`,
    [businessId, day],
  );
  return rows;
}
