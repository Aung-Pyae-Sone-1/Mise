\set VERBOSITY terse
BEGIN;

-- setup: one valid row of each kind (rolled back at the end)
INSERT INTO businesses (name) VALUES ('Test Cafe') RETURNING id AS biz \gset
INSERT INTO users (business_id, name, email, username, password_hash, role)
  VALUES (:biz, 'Ann', 'ann@test.local', 'ann', 'x', 'owner') RETURNING id AS usr \gset
INSERT INTO ingredients (business_id, name, unit, cost_per_unit)
  VALUES (:biz, 'Chicken', 'g', 0.0120) RETURNING id AS ing \gset
INSERT INTO menu_items (business_id, name, price)
  VALUES (:biz, 'Pho', 120) RETURNING id AS item \gset
INSERT INTO recipes (menu_item_id, ingredient_id, manual_qty)
  VALUES (:item, :ing, 150);
INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end)
  VALUES (:biz, :usr, 'day.csv', '2026-11-01', '2026-11-01') RETURNING id AS upl \gset
INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity)
  VALUES (:biz, :item, :upl, '2026-11-01', 3);
INSERT INTO sales_summaries (upload_id, summary_text, source)
  VALUES (:upl, 'ok', 'template');

\echo TEST 1: role 'boss' -> expect ERROR
SAVEPOINT t;
INSERT INTO users (business_id, name, email, username, password_hash, role)
  VALUES (:biz, 'Bob', 'bob@test.local', 'bob', 'x', 'boss');
ROLLBACK TO t;

\echo TEST 2: duplicate email -> expect ERROR
SAVEPOINT t;
INSERT INTO users (business_id, name, email, username, password_hash, role)
  VALUES (:biz, 'Ann2', 'ann@test.local', 'ann2', 'x', 'staff');
ROLLBACK TO t;

\echo TEST 2b: duplicate username -> expect ERROR
SAVEPOINT t;
INSERT INTO users (business_id, name, email, username, password_hash, role)
  VALUES (:biz, 'Ann3', 'ann3@test.local', 'ann', 'x', 'staff');
ROLLBACK TO t;

\echo TEST 3: user for a business that does not exist -> expect ERROR
SAVEPOINT t;
INSERT INTO users (business_id, name, email, username, password_hash, role)
  VALUES (999999999, 'Cy', 'cy@test.local', 'cy', 'x', 'staff');
ROLLBACK TO t;

\echo TEST 4: business with no name -> expect ERROR
SAVEPOINT t;
INSERT INTO businesses (name) VALUES (NULL);
ROLLBACK TO t;

\echo TEST 5: same ingredient name twice in one business -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredients (business_id, name, unit) VALUES (:biz, 'Chicken', 'g');
ROLLBACK TO t;

\echo TEST 6: unit 'kg' -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredients (business_id, name, unit) VALUES (:biz, 'Rice', 'kg');
ROLLBACK TO t;

\echo TEST 7: negative cost -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredients (business_id, name, unit, cost_per_unit)
  VALUES (:biz, 'Rice', 'g', -1);
ROLLBACK TO t;

\echo TEST 8: min_level greater than max_level -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredients (business_id, name, unit, min_level, max_level)
  VALUES (:biz, 'Rice', 'g', 500, 100);
ROLLBACK TO t;

\echo TEST 9: batch remaining more than received -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining)
  VALUES (:ing, 100, 200);
ROLLBACK TO t;

\echo TEST 10: batch expires before it was received -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, expires_at)
  VALUES (:ing, 100, 100, '2026-11-10', '2026-11-01');
ROLLBACK TO t;

\echo TEST 11: batch received quantity 0 -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining)
  VALUES (:ing, 0, 0);
ROLLBACK TO t;

\echo TEST 12: negative menu price -> expect ERROR
SAVEPOINT t;
INSERT INTO menu_items (business_id, name, price) VALUES (:biz, 'Free lunch', -5);
ROLLBACK TO t;

\echo TEST 13: same ingredient twice in one recipe -> expect ERROR
SAVEPOINT t;
INSERT INTO recipes (menu_item_id, ingredient_id, manual_qty) VALUES (:item, :ing, 10);
ROLLBACK TO t;

\echo TEST 14: manual quantity 0 -> expect ERROR
SAVEPOINT t;
INSERT INTO ingredients (business_id, name, unit) VALUES (:biz, 'Salt', 'g');
INSERT INTO recipes (menu_item_id, ingredient_id, manual_qty)
  VALUES (:item, (SELECT id FROM ingredients WHERE name = 'Salt'), 0);
ROLLBACK TO t;

\echo TEST 15: upload ends before it starts -> expect ERROR
SAVEPOINT t;
INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end)
  VALUES (:biz, :usr, 'bad.csv', '2026-11-05', '2026-11-01');
ROLLBACK TO t;

\echo TEST 16: upload status 'done' -> expect ERROR
SAVEPOINT t;
INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
  VALUES (:biz, :usr, 'bad.csv', '2026-11-01', '2026-11-01', 'done');
ROLLBACK TO t;

\echo TEST 17: sale quantity 0 -> expect ERROR
SAVEPOINT t;
INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity)
  VALUES (:biz, :item, :upl, '2026-11-01', 0);
ROLLBACK TO t;

\echo TEST 18: sale of a menu item that does not exist -> expect ERROR
SAVEPOINT t;
INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity)
  VALUES (:biz, 999999999, :upl, '2026-11-01', 1);
ROLLBACK TO t;

\echo TEST 19: second summary for the same upload -> expect ERROR
SAVEPOINT t;
INSERT INTO sales_summaries (upload_id, summary_text, source) VALUES (:upl, 'again', 'llm');
ROLLBACK TO t;

\echo TEST 20: summary source 'gpt' -> expect ERROR
SAVEPOINT t;
INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end)
  VALUES (:biz, :usr, 'two.csv', '2026-11-02', '2026-11-02') RETURNING id AS upl2 \gset
INSERT INTO sales_summaries (upload_id, summary_text, source) VALUES (:upl2, 'x', 'gpt');
ROLLBACK TO t;

\echo TEST 21: delete a user who has uploads -> expect ERROR
SAVEPOINT t;
DELETE FROM users WHERE id = :usr;
ROLLBACK TO t;

\echo TEST 22: delete an ingredient used in a recipe -> expect ERROR
SAVEPOINT t;
DELETE FROM ingredients WHERE id = :ing;
ROLLBACK TO t;

ROLLBACK;