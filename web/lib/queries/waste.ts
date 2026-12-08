import { pool } from "@/lib/db";
import type { Period } from "@/lib/queries/periods";
import type { Unit } from "@/lib/units";

// The waste report (plan, section 2: Reports and dashboard). Two separate
// categories, never added together:
//
//   waste    = stock thrown away ('discard', mostly expired) + stock lost ('loss').
//              Recorded facts.
//   over-use = actual use (v_daily_usage) - expected use (sales x typed-in recipe).
//              Raw numbers with their sign; its total is net.
//
// 'correction' adjustments are never added: a count lower than the records
// already shows up as higher actual use, so adding it would count it twice.
// Baht = quantity x the ingredient's current cost per unit. An ingredient with
// no cost gets no baht, and is left out of the totals.

export type WasteLine = {
  ingredient_id: number;
  ingredient: string;
  unit: Unit;
  has_cost: boolean;
  // waste
  thrown_away: string; // quantity, 0 or more
  lost: string;
  thrown_cost: string | null; // thrown away x cost, in baht; null without a cost
  lost_cost: string | null; // lost x cost
  waste_cost: string | null; // thrown_cost + lost_cost, so a row always adds up
  // over-use; the quantities are null when the ingredient was never counted on two days in a row in the period
  usage_days: number; // days with a usage row (counted that day and the day before)
  expected: string | null;
  actual: string | null;
  difference: string | null; // actual - expected
  difference_percent: string | null; // null when expected is 0
  difference_cost: string | null;
};

export type WasteReport = {
  lines: WasteLine[];
  waste_total: string; // sum of waste_cost over ingredients with a cost
  over_use_total: string; // net: sum of difference_cost over ingredients with a cost
  missing_cost: string[]; // ingredients that had something to report but no cost per unit
};

export async function getWasteReport(businessId: number, period: Period): Promise<WasteReport> {
  // One statement, in named steps (CTEs). Each step is small enough to check on its own.
  const { rows } = await pool.query<WasteLine & { waste_total: string; over_use_total: string }>(
    `WITH usage AS (
       -- what really left the shelf, per ingredient and day (view from migration 015)
       SELECT ingredient_id, day, actual_use
         FROM v_daily_usage
        WHERE business_id = $1 AND day BETWEEN $2 AND $3
     ), expected AS (
       -- what the typed-in recipes say the sales should have used, per ingredient and day
       SELECT r.ingredient_id, s.sold_on AS day, sum(s.quantity * r.manual_qty) AS qty
         FROM sales s
         JOIN recipes r ON r.menu_item_id = s.menu_item_id AND r.business_id = s.business_id
        WHERE s.business_id = $1 AND s.sold_on BETWEEN $2 AND $3 AND r.manual_qty IS NOT NULL
        GROUP BY r.ingredient_id, s.sold_on
     ), over_use AS (
       -- ONLY the days that have a usage row: a day without counts must not
       -- look like the kitchen used less than expected
       SELECT u.ingredient_id, count(*)::int AS usage_days,
              sum(u.actual_use) AS actual, COALESCE(sum(e.qty), 0) AS expected
         FROM usage u
         LEFT JOIN expected e ON e.ingredient_id = u.ingredient_id AND e.day = u.day
        GROUP BY u.ingredient_id
     ), removed AS (
       -- waste: every discard and loss in the period, counted or not that day
       SELECT a.ingredient_id,
              COALESCE(-sum(a.qty_change) FILTER (WHERE a.reason = 'discard'), 0) AS thrown_away,
              COALESCE(-sum(a.qty_change) FILTER (WHERE a.reason = 'loss'), 0)    AS lost
         FROM stock_adjustments a
         JOIN ingredients i ON i.id = a.ingredient_id
        WHERE i.business_id = $1 AND a.adjusted_on BETWEEN $2 AND $3 AND a.reason IN ('discard', 'loss')
        GROUP BY a.ingredient_id
     ), lines AS (
       SELECT i.id AS ingredient_id, i.name AS ingredient, i.unit, i.cost_per_unit IS NOT NULL AS has_cost,
              COALESCE(r.thrown_away, 0) AS thrown_away,
              COALESCE(r.lost, 0)        AS lost,
              round(COALESCE(r.thrown_away, 0) * i.cost_per_unit, 2) AS thrown_cost,
              round(COALESCE(r.lost, 0) * i.cost_per_unit, 2)        AS lost_cost,
              COALESCE(o.usage_days, 0)  AS usage_days,
              o.expected, o.actual,
              o.actual - o.expected AS difference,
              round((o.actual / NULLIF(o.expected, 0) - 1) * 100, 1) AS difference_percent,
              round((o.actual - o.expected) * i.cost_per_unit, 2) AS difference_cost
         FROM ingredients i
         LEFT JOIN over_use o ON o.ingredient_id = i.id
         LEFT JOIN removed r  ON r.ingredient_id = i.id
        WHERE i.business_id = $1 AND (o.ingredient_id IS NOT NULL OR r.ingredient_id IS NOT NULL)
     )
     -- Totals with window functions: the same rounded numbers the rows show,
     -- so the rows on screen always add up to the total. sum() skips the nulls
     -- of ingredients without a cost.
     SELECT lines.*,
            thrown_cost + lost_cost AS waste_cost,
            COALESCE(sum(thrown_cost + lost_cost) OVER (), 0) AS waste_total,
            COALESCE(sum(difference_cost) OVER (), 0) AS over_use_total
       FROM lines
      ORDER BY ingredient`,
    [businessId, period.from, period.to],
  );

  // Every row carries the same two totals; take them once, keep the rest as lines.
  const lines: WasteLine[] = rows.map((r) => {
    const { waste_total, over_use_total, ...line } = r;
    void waste_total;
    void over_use_total;
    return line;
  });
  return {
    lines,
    waste_total: rows[0]?.waste_total ?? "0",
    over_use_total: rows[0]?.over_use_total ?? "0",
    missing_cost: lines.filter((l) => !l.has_cost).map((l) => l.ingredient), // every line has something to report
  };
}
