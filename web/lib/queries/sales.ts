import { pool } from "@/lib/db";
import type { Period } from "@/lib/queries/periods";

// Sales numbers for the owner's dashboard (plan, section 2: Reports and dashboard).
// Sales revenue = quantity x the price at the time of sale (sales.unit_price).
// Everything is anchored on the LAST DAY WITH UPLOADED SALES, like the reports,
// because sales arrive once a day at closing. Money stays text (exact NUMERIC).

export type SalesSummary = {
  from: string; // the last 7 days
  to: string;
  sales: string;
  previous_sales: string; // the 7 days before
  change_percent: string | null; // "8.4" = 8.4% more; null when the 7 days before had no sales
};

// The last 7 days against the 7 days before. null: no sales uploaded yet.
export async function salesSummary(businessId: number): Promise<SalesSummary | null> {
  const { rows } = await pool.query<SalesSummary>(
    `WITH last AS (
       SELECT max(sold_on) AS day FROM sales WHERE business_id = $1
     ), periods AS (
       -- n = 0: the last 7 days; n = 1: the 7 days before
       SELECT n, last.day - 7 * n - 6 AS from_day, last.day - 7 * n AS to_day
         FROM last, generate_series(0, 1) AS n
        WHERE last.day IS NOT NULL
     ), totals AS (
       SELECT p.n, p.from_day, p.to_day, COALESCE(sum(s.quantity * s.unit_price), 0) AS sales
         FROM periods p
         LEFT JOIN sales s ON s.business_id = $1 AND s.sold_on BETWEEN p.from_day AND p.to_day
        GROUP BY p.n, p.from_day, p.to_day
     ), compared AS (
       -- lag() puts the older period's sales next to the newer one
       SELECT n, from_day, to_day, sales, lag(sales) OVER (ORDER BY n DESC) AS previous_sales
         FROM totals
     )
     SELECT from_day AS "from", to_day AS "to", sales, previous_sales,
            round((sales / NULLIF(previous_sales, 0) - 1) * 100, 1) AS change_percent
       FROM compared
      WHERE n = 0`,
    [businessId],
  );
  return rows[0] ?? null;
}

export type DaySales = { day: string; sales: string };

// Sales per day in a period, with 0 for days without sales, so a chart has no gaps.
export async function dailySales(businessId: number, period: Period): Promise<DaySales[]> {
  const { rows } = await pool.query<DaySales>(
    `SELECT d::date AS day, COALESCE(sum(s.quantity * s.unit_price), 0) AS sales
       FROM generate_series($2::date, $3::date, interval '1 day') AS d
       LEFT JOIN sales s ON s.business_id = $1 AND s.sold_on = d::date
      GROUP BY d
      ORDER BY d`,
    [businessId, period.from, period.to],
  );
  return rows;
}

export type SalesWeek = {
  start: string; // Monday
  end: string; // Sunday, or the last day with sales for the week that is not over yet
  days: number; // 7, or fewer for the week that is not over yet
};

export type WeeklyDishSales = {
  weeks: SalesWeek[]; // oldest first; the last one is the current week
  dishes: { menu_item_id: number; name: string; active: boolean; sales: string[] }[]; // sales per week, same order as weeks
  totals: string[]; // all dishes together, per week
};

export const WEEKS_SHOWN = 5; // the current week and the 4 before it

// Sales revenue per dish per week, Monday to Sunday (Postgres weeks start on
// Monday). Every active dish is listed, even with no sales, so a dish that
// stopped selling is seen; a dish taken off the menu only if it sold in these
// weeks. Sorted by the last FULL week, best first: the newest week can hold
// only one day (on a Monday), and one day is too little to rank dishes by.
// null: no sales uploaded yet.
export async function weeklyDishSales(businessId: number): Promise<WeeklyDishSales | null> {
  const { rows } = await pool.query<{
    menu_item_id: number; name: string; active: boolean;
    week_start: string; week_end: string; days: number; sales: string; week_total: string;
  }>(
    `WITH last AS (
       SELECT max(sold_on) AS day FROM sales WHERE business_id = $1
     ), weeks AS (
       SELECT w.start, least(w.start + 6, last.day) AS "end"
         FROM last,
              LATERAL (SELECT date_trunc('week', last.day)::date - 7 * n AS start
                         FROM generate_series(0, $2::int - 1) AS n) AS w
        WHERE last.day IS NOT NULL
     ), sold AS (
       SELECT s.menu_item_id, date_trunc('week', s.sold_on)::date AS week_start,
              sum(s.quantity * s.unit_price) AS sales
         FROM sales s
        WHERE s.business_id = $1 AND s.sold_on BETWEEN (SELECT min(start) FROM weeks) AND (SELECT max("end") FROM weeks)
        GROUP BY s.menu_item_id, date_trunc('week', s.sold_on)
     ), dishes AS (
       SELECT m.id, m.name, m.active
         FROM menu_items m
        WHERE m.business_id = $1 AND (m.active OR m.id IN (SELECT menu_item_id FROM sold))
     ), grid AS (
       -- every dish x every week, 0 where it sold nothing
       SELECT d.id AS menu_item_id, d.name, d.active, w.start AS week_start, w."end" AS week_end,
              (w."end" - w.start + 1)::int AS days, COALESCE(s.sales, 0) AS sales
         FROM dishes d
        CROSS JOIN weeks w
         LEFT JOIN sold s ON s.menu_item_id = d.id AND s.week_start = w.start
     )
     SELECT g.*,
            -- window functions: all dishes of the same week, and each dish's sales in the
            -- last full week (to sort by): the newest week with 7 days, the latest if none has
            sum(g.sales) OVER (PARTITION BY g.week_start) AS week_total,
            max(g.sales) FILTER (WHERE g.week_start = COALESCE(
                (SELECT max(start) FROM weeks WHERE "end" = start + 6),
                (SELECT max(start) FROM weeks)))
              OVER (PARTITION BY g.menu_item_id) AS sort_sales
       FROM grid g
      ORDER BY sort_sales DESC, g.name, g.week_start`,
    [businessId, WEEKS_SHOWN],
  );
  if (rows.length === 0) return null;

  // The rows come as dish x week; turn them into one row per dish (no maths here).
  const weeks = rows
    .filter((r) => r.menu_item_id === rows[0].menu_item_id)
    .map((r) => ({ start: r.week_start, end: r.week_end, days: r.days }));
  const dishes: WeeklyDishSales["dishes"] = [];
  for (const r of rows) {
    if (dishes.at(-1)?.menu_item_id !== r.menu_item_id) {
      dishes.push({ menu_item_id: r.menu_item_id, name: r.name, active: r.active, sales: [] });
    }
    dishes.at(-1)!.sales.push(r.sales);
  }
  const totals = rows.filter((r) => r.menu_item_id === rows[0].menu_item_id).map((r) => r.week_total);
  return { weeks, dishes, totals };
}
