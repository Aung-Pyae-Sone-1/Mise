-- EXPLAIN ANALYZE demo: does idx_sales_business_sold_on help?
-- Run from /db:  psql "$DATABASE_URL" -f explain_demo.sql
-- Everything happens inside one transaction that is rolled back at the end,
-- so the 500,000 temporary rows and the dropped index leave no trace.

\pset pager off

-- the id of the demo business (identity ids do not start at 1 after earlier runs)
SELECT min(id) AS biz FROM businesses \gset

BEGIN;

-- 500,000 temporary sales rows, dated 2024-2025 (the real data is Oct-Nov 2026)
INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price)
SELECT :biz,
       (SELECT min(id) FROM menu_items) + g % 11,
       (SELECT min(id) FROM uploads),
       DATE '2024-01-01' + (g % 700),
       1 + g % 5,
       100
FROM generate_series(1, 500000) g;

ANALYZE sales;

\echo
\echo === WITH the index ===
EXPLAIN (ANALYZE, BUFFERS)
SELECT sold_on, SUM(quantity) FROM sales
WHERE business_id = :biz AND sold_on BETWEEN '2026-11-22' AND '2026-11-28'
GROUP BY sold_on;

DROP INDEX idx_sales_business_sold_on;

\echo
\echo === WITHOUT the index ===
EXPLAIN (ANALYZE, BUFFERS)
SELECT sold_on, SUM(quantity) FROM sales
WHERE business_id = :biz AND sold_on BETWEEN '2026-11-22' AND '2026-11-28'
GROUP BY sold_on;

ROLLBACK;

\echo
\echo === After ROLLBACK: the real data must be back (612 rows) ===
SELECT count(*) AS sales_rows FROM sales;
