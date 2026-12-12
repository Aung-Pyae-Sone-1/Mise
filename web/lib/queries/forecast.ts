import { pool } from "@/lib/db";

// What the forecast is made from (plan, section 2: Forecast and "will run out").
// The ML service never reads the database: we send it these rows as JSON.

export const HISTORY_DAYS = 56; // at most 8 weeks of sales history
export const MIN_HISTORY_DAYS = 14; // the ML service needs every weekday at least twice

export type HistoryRun = { first_day: string; last_day: string; days: number };

// The latest UNBROKEN run of days with sales of active dishes, at most 56 days.
// The service refuses a history with missing days, and filling a missing day
// with 0 would pretend the restaurant sold nothing, so the run stops at the
// newest gap.
//
// "Gaps and islands": number the days in order (row_number). In an unbroken run,
// day minus its number stays the same (1 Nov - 1, 2 Nov - 2, 3 Nov - 3 are all
// 31 Oct). After a gap it jumps. So that value names each run (an "island"),
// and the newest day's island is the latest run.
// null: no sales of active dishes yet.
export async function latestSalesRun(businessId: number): Promise<HistoryRun | null> {
  const { rows } = await pool.query<HistoryRun>(
    `WITH days AS (
       SELECT DISTINCT s.sold_on AS day
         FROM sales s
         JOIN menu_items m ON m.id = s.menu_item_id AND m.business_id = $1 AND m.active
        WHERE s.business_id = $1
     ), islands AS (
       SELECT day, day - (row_number() OVER (ORDER BY day))::int AS island FROM days
     ), latest AS (
       SELECT min(day) AS first_day, max(day) AS last_day
         FROM islands
        WHERE island = (SELECT island FROM islands ORDER BY day DESC LIMIT 1)
     )
     SELECT greatest(first_day, last_day - ($2::int - 1)) AS first_day, last_day,
            last_day - greatest(first_day, last_day - ($2::int - 1)) + 1 AS days
       FROM latest
      WHERE last_day IS NOT NULL`,
    [businessId, HISTORY_DAYS],
  );
  return rows[0] ?? null;
}

export type DishDay = { menu_item_id: number; day: string; qty: number };

// Servings per active dish per day in the run. A dish that sold nothing on a
// day has no row; the service counts that as 0 (the day itself has sales).
export async function salesInRun(businessId: number, run: HistoryRun): Promise<DishDay[]> {
  const { rows } = await pool.query<DishDay>(
    `SELECT s.menu_item_id, s.sold_on AS day, sum(s.quantity)::int AS qty
       FROM sales s
       JOIN menu_items m ON m.id = s.menu_item_id AND m.business_id = $1 AND m.active
      WHERE s.business_id = $1 AND s.sold_on BETWEEN $2 AND $3
      GROUP BY s.menu_item_id, s.sold_on
      ORDER BY s.sold_on, s.menu_item_id`,
    [businessId, run.first_day, run.last_day],
  );
  return rows;
}

export type RecipeAmount = { ingredient_id: number; menu_item_id: number; qty: string };

// How much of each ingredient one serving uses: the REAL amount (learned where
// recipe learning found one, else the typed-in amount), the same rule as the
// real cost of a dish. Active dishes and active ingredients only.
export async function forecastRecipes(businessId: number): Promise<RecipeAmount[]> {
  const { rows } = await pool.query<RecipeAmount>(
    `SELECT r.ingredient_id, r.menu_item_id, COALESCE(r.learned_qty, r.manual_qty) AS qty
       FROM recipes r
       JOIN menu_items m  ON m.id = r.menu_item_id  AND m.business_id = r.business_id AND m.active
       JOIN ingredients i ON i.id = r.ingredient_id AND i.business_id = r.business_id AND i.active
      WHERE r.business_id = $1
      ORDER BY r.ingredient_id, r.menu_item_id`,
    [businessId],
  );
  return rows;
}
