-- Daily actual usage per ingredient: how much really left the shelf by cooking.
--
--   actual_use(day D) = count at the end of D-1
--                     + deliveries received on D
--                     + discards and losses on D   (negative numbers)
--                     - count at the end of D
--
-- Left out on purpose:
--   * 'correction' adjustments and 'correction' batches. A count that is lower than
--     the batches makes a negative correction every evening; counting it would cancel
--     out the cooking and every day would come out as 0.
--   * days without a count on both D-1 and D (no row for those days).
-- If an ingredient is counted twice in one business day, the latest count is used.
-- Days are business days (migration 014), not calendar days.

CREATE VIEW v_daily_usage AS
WITH counts AS (
  -- the latest count of each ingredient in each business day
  SELECT DISTINCT ON (x.ingredient_id, x.day)
         x.ingredient_id, x.business_id, x.day, x.counted_qty
    FROM (SELECT c.ingredient_id, i.business_id, c.counted_qty, c.counted_at,
                 business_day(i.business_id, c.counted_at) AS day
            FROM stock_counts c
            JOIN ingredients i ON i.id = c.ingredient_id) x
   ORDER BY x.ingredient_id, x.day, x.counted_at DESC
), paired AS (
  -- put yesterday's count next to today's
  SELECT business_id, ingredient_id, day,
         lag(counted_qty) OVER w AS start_stock,
         lag(day)         OVER w AS previous_day,
         counted_qty              AS end_stock
    FROM counts
  WINDOW w AS (PARTITION BY ingredient_id ORDER BY day)
)
SELECT p.business_id,
       p.ingredient_id,
       p.day,
       p.start_stock,
       d.delivered,
       r.removed,
       p.end_stock,
       p.start_stock + d.delivered + r.removed - p.end_stock AS actual_use
  FROM paired p
  CROSS JOIN LATERAL (
    SELECT COALESCE(sum(b.qty_received), 0) AS delivered
      FROM ingredient_batches b
     WHERE b.ingredient_id = p.ingredient_id AND b.received_at = p.day AND b.source = 'delivery'
  ) d
  CROSS JOIN LATERAL (
    SELECT COALESCE(sum(a.qty_change), 0) AS removed
      FROM stock_adjustments a
     WHERE a.ingredient_id = p.ingredient_id AND a.adjusted_on = p.day AND a.reason IN ('discard', 'loss')
  ) r
 WHERE p.previous_day = p.day - 1;
