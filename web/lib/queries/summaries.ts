import { pool } from "@/lib/db";

// Sales summaries (plan, section 2: AI sales summaries). A summary belongs to a
// PERIOD: the newest day with sales, a finished Monday-to-Sunday week, or a
// finished calendar month. This file holds the SQL: which periods may be
// summarised, the numbers of one period, and clearing summaries when sales change.
// Every number is worked out here, in SQL. The code after it only formats them.

type Queryable = { query: typeof pool.query };

export const SUMMARY_KINDS = ["day", "week", "month"] as const;
export type SummaryKind = (typeof SUMMARY_KINDS)[number];

export type SummaryPeriod = { kind: SummaryKind; start: string; end: string };

export const WEEKS_OFFERED = 4; // the last 4 finished weeks
export const MONTHS_OFFERED = 3; // the last 3 finished months

// The earlier period a summary is compared with:
// a day with the same weekday one week before, a week with the week before,
// a month with the month before. The rule is written twice in SQL below: as
// e_start / e_end in summaryNumbers(), and as the CASE in clearSummaries().

// Which periods the owner may summarise, newest first:
// - day:   only the newest day with sales;
// - week:  the last 4 FINISHED Monday-to-Sunday weeks (Sunday on or before the
//          newest day with sales) that have at least one day of sales;
// - month: the same for calendar months, the last 3.
// A week or month still running is never offered: its summary would be out of
// date the next evening.
export async function summaryPeriods(businessId: number): Promise<SummaryPeriod[]> {
  const { rows } = await pool.query<SummaryPeriod>(
    `WITH bounds AS (
       SELECT min(sold_on) AS first_day, max(sold_on) AS last_day FROM sales WHERE business_id = $1
     ), candidates AS (
       SELECT 'day' AS kind, last_day AS start, last_day AS "end"
         FROM bounds WHERE last_day IS NOT NULL
       UNION ALL
       -- every Monday from the week of the first sale, while its Sunday has passed
       SELECT 'week', w::date, w::date + 6
         FROM bounds,
              generate_series((first_day - (extract(isodow FROM first_day)::int - 1))::timestamp,
                              (last_day - 6)::timestamp, interval '7 days') AS w
       UNION ALL
       -- every 1st of a month from the month of the first sale, while its last day has passed
       SELECT 'month', m::date, (m + interval '1 month')::date - 1
         FROM bounds,
              generate_series((first_day - (extract(day FROM first_day)::int - 1))::timestamp,
                              last_day::timestamp, interval '1 month') AS m
        WHERE (m + interval '1 month')::date - 1 <= last_day
     ), ranked AS (
       SELECT c.kind, c.start, c."end",
              row_number() OVER (PARTITION BY c.kind ORDER BY c.start DESC) AS n
         FROM candidates c
        WHERE EXISTS (SELECT 1 FROM sales s
                       WHERE s.business_id = $1 AND s.sold_on BETWEEN c.start AND c."end")
     )
     SELECT kind, start, "end"
       FROM ranked
      WHERE n <= CASE kind WHEN 'day' THEN 1 WHEN 'week' THEN $2 ELSE $3 END
      ORDER BY array_position(ARRAY['day', 'week', 'month'], kind), start DESC`,
    [businessId, WEEKS_OFFERED, MONTHS_OFFERED],
  );
  return rows;
}

// The period the owner asked for, if it is one they may summarise; else null.
// The server checks this itself: anything from the browser can be changed.
export async function findSummaryPeriod(
  businessId: number,
  kind: SummaryKind,
  start: string,
): Promise<SummaryPeriod | null> {
  return (await summaryPeriods(businessId)).find((p) => p.kind === kind && p.start === start) ?? null;
}

export type DishSales = { name: string; servings: string; sales: string };
export type DishDrop = { name: string; servings: string; earlier_servings: string; change_percent: string };

export type SummaryNumbers = {
  kind: SummaryKind;
  start: string;
  end: string;
  days: number;
  days_with_sales: number;
  sales: string; // baht, exact
  servings: string;
  average_per_day: string; // sales / days WITH sales, rounded to satang (0 if none)
  earlier_start: string;
  earlier_end: string;
  earlier_days: number;
  earlier_days_with_sales: number;
  earlier_sales: string;
  earlier_servings: string;
  earlier_average_per_day: string;
  comparable: boolean; // both periods have sales on every day
  change_percent: string | null; // per-day sales vs the earlier period; null when not comparable
  best: DishSales[]; // up to 3, by sales
  slowest: { name: string; servings: string }[]; // up to 3 active dishes, by servings (0 included)
  drops: DishDrop[]; // up to 3, only when comparable
};

// A dish's drop is only news if it sold enough before: at least this many
// servings in the earlier period, and down by at least DROP_PERCENT.
export const DROP_MIN_SERVINGS = { day: 5, week: 10, month: 20 } as const;
export const DROP_PERCENT = 10;

// All the numbers of one period, from one SQL statement.
// - Sales = quantity x the price at the time of sale (sales.unit_price).
// - Comparisons use sales PER DAY, so a 31-day month is fair against a
//   30-day one. For a day or a week (same length) that is the same as comparing
//   totals. The average per day divides by the days that HAD sales, so a month
//   with days missing is not made to look weaker than it was.
// - No comparison unless BOTH periods have sales on every day: a missing upload
//   must never look like a drop.
export async function summaryNumbers(businessId: number, period: SummaryPeriod): Promise<SummaryNumbers> {
  const { rows } = await pool.query<{ numbers: SummaryNumbers }>(
    `WITH p AS (
       SELECT $2::text AS kind, $3::date AS start, $4::date AS "end",
              CASE WHEN $2 = 'month' THEN ($3::date - interval '1 month')::date ELSE $3::date - 7 END AS e_start,
              CASE WHEN $2 = 'month' THEN $3::date - 1                         ELSE $4::date - 7 END AS e_end
     ), counted AS (
       SELECT count(DISTINCT s.sold_on) FILTER (WHERE s.sold_on BETWEEN p.start AND p."end")   AS days_with_sales,
              count(DISTINCT s.sold_on) FILTER (WHERE s.sold_on BETWEEN p.e_start AND p.e_end) AS e_days_with_sales
         FROM p
         LEFT JOIN sales s ON s.business_id = $1 AND s.sold_on BETWEEN p.e_start AND p."end"
     ), dishes AS (
       -- every dish of this business with its numbers in both periods
       SELECT m.name, m.active,
              COALESCE(sum(s.quantity)                FILTER (WHERE s.sold_on BETWEEN p.start AND p."end"), 0)   AS servings,
              COALESCE(sum(s.quantity * s.unit_price) FILTER (WHERE s.sold_on BETWEEN p.start AND p."end"), 0)   AS sales,
              COALESCE(sum(s.quantity)                FILTER (WHERE s.sold_on BETWEEN p.e_start AND p.e_end), 0) AS e_servings,
              COALESCE(sum(s.quantity * s.unit_price) FILTER (WHERE s.sold_on BETWEEN p.e_start AND p.e_end), 0) AS e_sales
         FROM p
        CROSS JOIN menu_items m
         LEFT JOIN sales s ON s.business_id = $1 AND s.menu_item_id = m.id
                          AND s.sold_on BETWEEN p.e_start AND p."end"
        WHERE m.business_id = $1
        GROUP BY m.id, m.name, m.active
     ), facts AS (
       SELECT p.kind, p.start, p."end", p.e_start, p.e_end,
              p."end" - p.start + 1     AS days,
              p.e_end - p.e_start + 1   AS e_days,
              c.days_with_sales, c.e_days_with_sales,
              COALESCE((SELECT sum(sales) FROM dishes), 0) AS sales,
              COALESCE((SELECT sum(servings) FROM dishes), 0) AS servings,
              COALESCE((SELECT sum(e_sales) FROM dishes), 0) AS e_sales,
              COALESCE((SELECT sum(e_servings) FROM dishes), 0) AS e_servings,
              c.days_with_sales = p."end" - p.start + 1
                AND c.e_days_with_sales = p.e_end - p.e_start + 1 AS comparable
         FROM p, counted c
     ), best AS (
       SELECT name, servings, sales,
              row_number() OVER (ORDER BY sales DESC, servings DESC, name) AS n
         FROM dishes WHERE sales > 0
     ), slowest AS (
       -- active dishes, 0 servings included; a best seller is never also "slowest"
       SELECT name, servings, row_number() OVER (ORDER BY servings, name) AS n
         FROM dishes
        WHERE active AND name NOT IN (SELECT name FROM best WHERE n <= 3)
     ), drops AS (
       SELECT d.name, d.servings, d.e_servings,
              round(((d.servings / f.days::numeric) / (d.e_servings / f.e_days::numeric) - 1) * 100, 1) AS change_percent
         FROM dishes d, facts f
        WHERE f.comparable
          AND d.e_servings >= CASE f.kind WHEN 'day' THEN $5::int WHEN 'week' THEN $6::int ELSE $7::int END
     ), drops_ranked AS (
       SELECT *, row_number() OVER (ORDER BY change_percent, name) AS n
         FROM drops WHERE change_percent <= -$8::numeric
     )
     SELECT jsonb_build_object(
       'kind', f.kind, 'start', f.start, 'end', f."end",
       'days', f.days, 'days_with_sales', f.days_with_sales,
       'sales', f.sales::text, 'servings', f.servings::text,
       'average_per_day', COALESCE(round(f.sales / NULLIF(f.days_with_sales, 0), 2), 0)::text,
       'earlier_start', f.e_start, 'earlier_end', f.e_end,
       'earlier_days', f.e_days, 'earlier_days_with_sales', f.e_days_with_sales,
       'earlier_sales', f.e_sales::text, 'earlier_servings', f.e_servings::text,
       'earlier_average_per_day', COALESCE(round(f.e_sales / NULLIF(f.e_days_with_sales, 0), 2), 0)::text,
       'comparable', f.comparable,
       'change_percent', CASE WHEN f.comparable AND f.e_sales > 0
                              THEN round(((f.sales / f.days) / (f.e_sales / f.e_days) - 1) * 100, 1)::text END,
       'best', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'servings', servings::text, 'sales', sales::text) ORDER BY n)
                           FROM best WHERE n <= 3), '[]'),
       'slowest', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'servings', servings::text) ORDER BY n)
                              FROM slowest WHERE n <= 3), '[]'),
       'drops', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'servings', servings::text,
                                   'earlier_servings', e_servings::text, 'change_percent', change_percent::text) ORDER BY n)
                            FROM drops_ranked WHERE n <= 3), '[]')
     ) AS numbers
     FROM facts f`,
    [businessId, period.kind, period.start, period.end,
     DROP_MIN_SERVINGS.day, DROP_MIN_SERVINGS.week, DROP_MIN_SERVINGS.month, DROP_PERCENT],
  );
  return rows[0].numbers;
}

// Sales on the days from..to have changed (an import, a replace or a delete).
// Delete every summary whose numbers used those days: its own period, OR the
// earlier period it was compared with. Called inside the same transaction as
// the change, so a summary never describes sales that are no longer there.
export async function clearSummaries(db: Queryable, businessId: number, from: string, to: string): Promise<void> {
  await db.query(
    `DELETE FROM sales_summaries
      WHERE business_id = $1
        AND period_end >= $2::date
        AND CASE WHEN kind = 'month' THEN (period_start - interval '1 month')::date
                 ELSE period_start - 7 END <= $3::date`,
    [businessId, from, to],
  );
}
