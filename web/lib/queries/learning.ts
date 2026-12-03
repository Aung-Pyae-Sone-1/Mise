import { HttpError } from "@/lib/auth/authorize";
import { pool, withTransaction } from "@/lib/db";
import type { SalesRow, UsageRow } from "@/lib/learning";

export const MIN_DAYS = 28; // the ML service needs 28 usage days per ingredient (phase 2)

export type LearningInput = {
  usage: UsageRow[];
  sales: SalesRow[];
  skipped: { ingredient_id: number; name: string; days: number }[]; // too few good days
  dropped: { negative: number; no_sales: number }; // days left out
};

// Collects what recipe learning needs, and leaves out what the ML service would
// refuse: days with negative usage (bad records), days without any sales (closed),
// and ingredients with fewer than MIN_DAYS good days.
export async function learningInput(businessId: number): Promise<LearningInput> {
  const sales = (
    await pool.query<SalesRow>(
      `SELECT menu_item_id, sold_on::text AS day, sum(quantity)::float8 AS qty
         FROM sales WHERE business_id = $1
        GROUP BY menu_item_id, sold_on
        ORDER BY sold_on, menu_item_id`,
      [businessId],
    )
  ).rows;
  const salesDays = new Set(sales.map((s) => s.day));

  // ::float8 here: the ML service works in floats anyway; the exact NUMERIC stays in the database.
  const all = (
    await pool.query<UsageRow & { name: string }>(
      `SELECT v.ingredient_id, i.name, v.day::text AS day, v.actual_use::float8 AS actual_use
         FROM v_daily_usage v JOIN ingredients i ON i.id = v.ingredient_id
        WHERE v.business_id = $1
        ORDER BY v.ingredient_id, v.day`,
      [businessId],
    )
  ).rows;

  const dropped = { negative: 0, no_sales: 0 };
  const good = all.filter((u) => {
    if (u.actual_use < 0) return dropped.negative++, false;
    if (!salesDays.has(u.day)) return dropped.no_sales++, false;
    return true;
  });

  const perIngredient = new Map<number, { name: string; rows: UsageRow[] }>();
  for (const u of good) {
    const entry = perIngredient.get(u.ingredient_id) ?? { name: u.name, rows: [] };
    entry.rows.push({ ingredient_id: u.ingredient_id, day: u.day, actual_use: u.actual_use });
    perIngredient.set(u.ingredient_id, entry);
  }

  const usage: UsageRow[] = [];
  const skipped: LearningInput["skipped"] = [];
  for (const [id, { name, rows }] of perIngredient) {
    if (rows.length >= MIN_DAYS) usage.push(...rows);
    else skipped.push({ ingredient_id: id, name, days: rows.length });
  }
  return { usage, sales, skipped, dropped };
}

// Replaces every learned quantity of the business in one transaction:
//  1. rows that only had a learned value are deleted,
//  2. learned values on rows the owner typed in are cleared,
//  3. the new values are written (a new row, or onto the owner's row).
// So nothing from an older run survives next to the new one.
export async function saveLearned(businessId: number, rows: { ingredient_id: number; menu_item_id: number; qty: number }[]) {
  return withTransaction(async (db) => {
    await db.query(`DELETE FROM recipes WHERE business_id = $1 AND manual_qty IS NULL`, [businessId]);
    await db.query(`UPDATE recipes SET learned_qty = NULL WHERE business_id = $1`, [businessId]);
    const written = await db.query(
      `INSERT INTO recipes (business_id, menu_item_id, ingredient_id, learned_qty)
       SELECT $1, m.id, i.id, round(r.qty::numeric, 3)
         FROM unnest($2::bigint[], $3::bigint[], $4::float8[]) AS r(menu_item_id, ingredient_id, qty)
         JOIN menu_items m ON m.id = r.menu_item_id AND m.business_id = $1
         JOIN ingredients i ON i.id = r.ingredient_id AND i.business_id = $1
       ON CONFLICT (menu_item_id, ingredient_id) DO UPDATE SET learned_qty = EXCLUDED.learned_qty`,
      [businessId, rows.map((r) => r.menu_item_id), rows.map((r) => r.ingredient_id), rows.map((r) => r.qty)],
    );
    if (written.rowCount !== rows.length) {
      throw new HttpError(409, "The menu or ingredients changed during learning. Run it again.");
    }
    return written.rowCount;
  });
}
