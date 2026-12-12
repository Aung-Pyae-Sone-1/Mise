-- Constraint tests. Run from /db:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests.sql
--
-- Each "expect_error" test tries something invalid and checks that Postgres refuses it
-- with the RIGHT kind of error (so a test cannot pass for the wrong reason).
-- If anything unexpected happens the script stops with "TEST FAILED". At the end it
-- lists every test that passed. Everything is rolled back, so nothing is saved.
-- Plain SQL only (no psql commands), so any client can run it.

BEGIN;

-- helpers (live only in this session)
CREATE TEMP TABLE results (n serial, label text);

CREATE PROCEDURE pg_temp.expect_error(label text, sqlstates text, stmt text)
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = ANY (string_to_array(sqlstates, ',')) THEN
      INSERT INTO results (label) VALUES ('refused: ' || label);
      RETURN;
    END IF;
    RAISE EXCEPTION 'TEST FAILED (%): expected error %, got % %', label, sqlstates, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'TEST FAILED (%): the statement was accepted but must be refused', label;
END $$;

CREATE PROCEDURE pg_temp.expect_ok(label text, stmt text)
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  INSERT INTO results (label) VALUES ('accepted: ' || label);
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'TEST FAILED (%): should be accepted, got % %', label, SQLSTATE, SQLERRM;
END $$;

-- setup: two businesses, each with a few valid rows
DO $$
DECLARE b1 bigint; b2 bigint; usr bigint; i1 bigint; i2 bigint; m1 bigint; m2 bigint; up1 bigint; up2 bigint;
BEGIN
  INSERT INTO businesses (name) VALUES ('Test Cafe') RETURNING id INTO b1;
  INSERT INTO businesses (name) VALUES ('Other Cafe') RETURNING id INTO b2;
  INSERT INTO users (business_id, name, email, username, password_hash, role)
    VALUES (b1, 'Ann', 'ann@test.local', 'ann', 'x', 'owner') RETURNING id INTO usr;
  INSERT INTO ingredients (business_id, name, unit, cost_per_unit) VALUES (b1, 'chicken', 'g', 0.0120) RETURNING id INTO i1;
  INSERT INTO ingredients (business_id, name, unit, cost_per_unit) VALUES (b2, 'beef', 'g', 0.0300) RETURNING id INTO i2;
  INSERT INTO menu_items (business_id, name, price) VALUES (b1, 'Pho', 120) RETURNING id INTO m1;
  INSERT INTO menu_items (business_id, name, price) VALUES (b2, 'Burger', 150) RETURNING id INTO m2;
  INSERT INTO recipes (menu_item_id, ingredient_id, business_id, manual_qty) VALUES (m1, i1, b1, 150);
  INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end)
    VALUES (b1, usr, 'day.csv', '2026-11-01', '2026-11-01') RETURNING id INTO up1;
  INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end)
    VALUES (b2, usr, 'other.csv', '2026-11-01', '2026-11-01') RETURNING id INTO up2;
  INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price)
    VALUES (b1, m1, up1, '2026-11-01', 3, 120);
  INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, fallback_reason)
    VALUES (b1, 'day', '2026-11-01', '2026-11-01', '{}', 'ok', 'template', 'no_api_key');
  INSERT INTO llm_usage (business_id, day, calls) VALUES (b1, '2026-11-01', 1);
  CREATE TEMP TABLE ids AS SELECT b1, b2, usr, i1, i2, m1, m2, up1, up2;
END $$;

CALL pg_temp.expect_error($l$role 'boss'$l$, '23514', $q$INSERT INTO users (business_id, name, email, username, password_hash, role) VALUES ((SELECT b1 FROM ids), 'Bob', 'bob@test.local', 'bob', 'x', 'boss')$q$);
CALL pg_temp.expect_error($l$duplicate email$l$, '23505', $q$INSERT INTO users (business_id, name, email, username, password_hash, role) VALUES ((SELECT b1 FROM ids), 'Ann2', 'ann@test.local', 'ann2', 'x', 'staff')$q$);
CALL pg_temp.expect_error($l$duplicate username$l$, '23505', $q$INSERT INTO users (business_id, name, email, username, password_hash, role) VALUES ((SELECT b1 FROM ids), 'Ann3', 'ann3@test.local', 'ann', 'x', 'staff')$q$);
CALL pg_temp.expect_error($l$email differs only by capital letters$l$, '23505', $q$INSERT INTO users (business_id, name, email, username, password_hash, role) VALUES ((SELECT b1 FROM ids), 'Ann4', 'ANN@test.local', 'ann4', 'x', 'staff')$q$);
CALL pg_temp.expect_error($l$username differs only by capital letters$l$, '23505', $q$INSERT INTO users (business_id, name, email, username, password_hash, role) VALUES ((SELECT b1 FROM ids), 'Ann5', 'ann5@test.local', 'ANN', 'x', 'staff')$q$);
CALL pg_temp.expect_error($l$user for a business that does not exist$l$, '23503', $q$INSERT INTO users (business_id, name, email, username, password_hash, role) VALUES (999999999, 'Cy', 'cy@test.local', 'cy', 'x', 'staff')$q$);
CALL pg_temp.expect_error($l$business with no name$l$, '23502', $q$INSERT INTO businesses (name) VALUES (NULL)$q$);
CALL pg_temp.expect_error($l$same ingredient name twice in one business$l$, '23505', $q$INSERT INTO ingredients (business_id, name, unit) VALUES ((SELECT b1 FROM ids), 'chicken', 'g')$q$);
CALL pg_temp.expect_error($l$ingredient name with a capital letter$l$, '23514', $q$INSERT INTO ingredients (business_id, name, unit) VALUES ((SELECT b1 FROM ids), 'Rice', 'g')$q$);
CALL pg_temp.expect_error($l$unit 'kg'$l$, '23514', $q$INSERT INTO ingredients (business_id, name, unit) VALUES ((SELECT b1 FROM ids), 'rice', 'kg')$q$);
CALL pg_temp.expect_error($l$negative ingredient cost$l$, '23514', $q$INSERT INTO ingredients (business_id, name, unit, cost_per_unit) VALUES ((SELECT b1 FROM ids), 'rice', 'g', -1)$q$);
CALL pg_temp.expect_error($l$min_level greater than max_level$l$, '23514', $q$INSERT INTO ingredients (business_id, name, unit, min_level, max_level) VALUES ((SELECT b1 FROM ids), 'rice', 'g', 500, 100)$q$);
CALL pg_temp.expect_error($l$batch remaining more than received$l$, '23514', $q$INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at) VALUES ((SELECT i1 FROM ids), 100, 200, '2026-11-01')$q$);
CALL pg_temp.expect_error($l$batch expires before it was received$l$, '23514', $q$INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, expires_at) VALUES ((SELECT i1 FROM ids), 100, 100, '2026-11-10', '2026-11-01')$q$);
CALL pg_temp.expect_error($l$batch received quantity 0$l$, '23514', $q$INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at) VALUES ((SELECT i1 FROM ids), 0, 0, '2026-11-01')$q$);
CALL pg_temp.expect_error($l$batch without a received date$l$, '23502', $q$INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining) VALUES ((SELECT i1 FROM ids), 100, 100)$q$);
CALL pg_temp.expect_error($l$negative menu price$l$, '23514', $q$INSERT INTO menu_items (business_id, name, price) VALUES ((SELECT b1 FROM ids), 'Free lunch', -5)$q$);
CALL pg_temp.expect_error($l$same ingredient twice in one recipe$l$, '23505', $q$INSERT INTO recipes (menu_item_id, ingredient_id, business_id, manual_qty) VALUES ((SELECT m1 FROM ids), (SELECT i1 FROM ids), (SELECT b1 FROM ids), 10)$q$);
CALL pg_temp.expect_error($l$recipe quantity 0$l$, '23514', $q$INSERT INTO ingredients (business_id, name, unit) VALUES ((SELECT b1 FROM ids), 'salt', 'g'); INSERT INTO recipes (menu_item_id, ingredient_id, business_id, manual_qty) VALUES ((SELECT m1 FROM ids), (SELECT id FROM ingredients WHERE name = 'salt'), (SELECT b1 FROM ids), 0)$q$);
CALL pg_temp.expect_error($l$recipe with no quantity at all$l$, '23514', $q$INSERT INTO ingredients (business_id, name, unit) VALUES ((SELECT b1 FROM ids), 'pepper', 'g'); INSERT INTO recipes (menu_item_id, ingredient_id, business_id) VALUES ((SELECT m1 FROM ids), (SELECT id FROM ingredients WHERE name = 'pepper'), (SELECT b1 FROM ids))$q$);
CALL pg_temp.expect_error($l$recipe joining another business's ingredient$l$, '23503', $q$INSERT INTO recipes (menu_item_id, ingredient_id, business_id, manual_qty) VALUES ((SELECT m1 FROM ids), (SELECT i2 FROM ids), (SELECT b1 FROM ids), 10)$q$);
CALL pg_temp.expect_error($l$recipe joining another business's menu item$l$, '23503', $q$INSERT INTO recipes (menu_item_id, ingredient_id, business_id, manual_qty) VALUES ((SELECT m2 FROM ids), (SELECT i1 FROM ids), (SELECT b1 FROM ids), 10)$q$);
CALL pg_temp.expect_error($l$upload ends before it starts$l$, '23514', $q$INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end) VALUES ((SELECT b1 FROM ids), (SELECT usr FROM ids), 'bad.csv', '2026-11-05', '2026-11-01')$q$);
CALL pg_temp.expect_error($l$upload status 'done'$l$, '23514', $q$INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status) VALUES ((SELECT b1 FROM ids), (SELECT usr FROM ids), 'bad.csv', '2026-11-01', '2026-11-01', 'done')$q$);
CALL pg_temp.expect_error($l$sale quantity 0$l$, '23514', $q$INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ((SELECT b1 FROM ids), (SELECT m1 FROM ids), (SELECT up1 FROM ids), '2026-11-01', 0, 120)$q$);
CALL pg_temp.expect_error($l$sale without a price$l$, '23502', $q$INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity) VALUES ((SELECT b1 FROM ids), (SELECT m1 FROM ids), (SELECT up1 FROM ids), '2026-11-01', 1)$q$);
CALL pg_temp.expect_error($l$sale with a negative price$l$, '23514', $q$INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ((SELECT b1 FROM ids), (SELECT m1 FROM ids), (SELECT up1 FROM ids), '2026-11-01', 1, -1)$q$);
CALL pg_temp.expect_error($l$sale of a menu item that does not exist$l$, '23503', $q$INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ((SELECT b1 FROM ids), 999999999, (SELECT up1 FROM ids), '2026-11-01', 1, 120)$q$);
CALL pg_temp.expect_error($l$sale of another business's menu item$l$, '23503', $q$INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ((SELECT b1 FROM ids), (SELECT m2 FROM ids), (SELECT up1 FROM ids), '2026-11-01', 1, 150)$q$);
CALL pg_temp.expect_error($l$sale in another business's upload$l$, '23503', $q$INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ((SELECT b1 FROM ids), (SELECT m1 FROM ids), (SELECT up2 FROM ids), '2026-11-01', 1, 120)$q$);
CALL pg_temp.expect_error($l$second summary for the same day$l$, '23505', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-01', '2026-11-01', '{}', 'again', 'llm', 'claude-haiku-5-5', NULL)$q$);
CALL pg_temp.expect_error($l$summary source 'gpt'$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-02', '{}', 'x', 'gpt', NULL, NULL)$q$);
CALL pg_temp.expect_error($l$summary kind 'year'$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'year', '2026-01-01', '2026-12-31', '{}', 'x', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$day summary longer than one day$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-03', '{}', 'x', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$week summary starting on a Tuesday$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'week', '2026-11-03', '2026-11-09', '{}', 'x', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$week summary of 6 days$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'week', '2026-11-02', '2026-11-07', '{}', 'x', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$month summary not starting on the 1st$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'month', '2026-11-02', '2026-12-01', '{}', 'x', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$month summary ending a day early$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'month', '2026-11-01', '2026-11-29', '{}', 'x', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$Claude summary without its model$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-02', '{}', 'x', 'llm', NULL, NULL)$q$);
CALL pg_temp.expect_error($l$Claude summary with a fallback reason$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-02', '{}', 'x', 'llm', 'claude-haiku-5-5', 'api_error')$q$);
CALL pg_temp.expect_error($l$template summary without a reason$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-02', '{}', 'x', 'template', NULL, NULL)$q$);
CALL pg_temp.expect_error($l$template summary reason 'tired'$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-02', '{}', 'x', 'template', NULL, 'tired')$q$);
CALL pg_temp.expect_error($l$summary with empty text$l$, '23514', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-02', '{}', '  ', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$summary without its facts$l$, '23502', $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'day', '2026-11-02', '2026-11-02', NULL, 'x', 'template', NULL, 'no_api_key')$q$);
CALL pg_temp.expect_error($l$Claude call count 0$l$, '23514', $q$INSERT INTO llm_usage (business_id, day, calls) VALUES ((SELECT b1 FROM ids), '2026-11-02', 0)$q$);
CALL pg_temp.expect_error($l$two Claude call rows for the same day$l$, '23505', $q$INSERT INTO llm_usage (business_id, day, calls) VALUES ((SELECT b1 FROM ids), '2026-11-01', 2)$q$);
CALL pg_temp.expect_error($l$adjustment of 0$l$, '23514', $q$INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ((SELECT i1 FROM ids), 0, 'correction', '2026-11-01')$q$);
CALL pg_temp.expect_error($l$discard that adds stock$l$, '23514', $q$INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ((SELECT i1 FROM ids), 50, 'discard', '2026-11-01')$q$);
CALL pg_temp.expect_error($l$adjustment reason 'oops'$l$, '23514', $q$INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ((SELECT i1 FROM ids), -5, 'oops', '2026-11-01')$q$);
CALL pg_temp.expect_error($l$adjustment without a date$l$, '23502', $q$INSERT INTO stock_adjustments (ingredient_id, qty_change, reason) VALUES ((SELECT i1 FROM ids), -5, 'loss')$q$);
CALL pg_temp.expect_error($l$delete a user who has uploads$l$, '23503,23001', $q$DELETE FROM users WHERE id = (SELECT usr FROM ids)$q$);
CALL pg_temp.expect_error($l$delete an ingredient used in a recipe$l$, '23503,23001', $q$DELETE FROM ingredients WHERE id = (SELECT i1 FROM ids)$q$);
CALL pg_temp.expect_error($l$delete a menu item that has sales$l$, '23503,23001', $q$DELETE FROM menu_items WHERE id = (SELECT m1 FROM ids)$q$);
CALL pg_temp.expect_error($l$login failure count 0$l$, '23514', $q$INSERT INTO login_failures (login, failures, last_failed_at) VALUES ('ann', 0, now())$q$);
CALL pg_temp.expect_error($l$login failure with capital letters$l$, '23514', $q$INSERT INTO login_failures (login, failures, last_failed_at) VALUES ('Ann', 1, now())$q$);
CALL pg_temp.expect_error($l$login failure without a time$l$, '23502', $q$INSERT INTO login_failures (login, failures) VALUES ('ann', 1)$q$);
CALL pg_temp.expect_error($l$batch source 'gift'$l$, '23514', $q$INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, source) VALUES ((SELECT i1 FROM ids), 10, 10, '2026-11-01', 'gift')$q$);
CALL pg_temp.expect_error($l$correction batch with an expiry date$l$, '23514', $q$INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, expires_at, source) VALUES ((SELECT i1 FROM ids), 10, 10, '2026-11-01', '2026-11-05', 'correction')$q$);
CALL pg_temp.expect_error($l$opening and closing at the same time$l$, '23514', $q$UPDATE businesses SET opens_at = '10:00', closes_at = '10:00' WHERE id = (SELECT b1 FROM ids)$q$);
CALL pg_temp.expect_error($l$closing window of 0 minutes$l$, '23514', $q$UPDATE businesses SET closing_window_minutes = 0 WHERE id = (SELECT b1 FROM ids)$q$);
CALL pg_temp.expect_error($l$closing window running into the next opening$l$, '23514', $q$UPDATE businesses SET opens_at = '11:00', closes_at = '10:30', closing_window_minutes = 60 WHERE id = (SELECT b1 FROM ids)$q$);
CALL pg_temp.expect_error($l$opening time with seconds$l$, '23514', $q$UPDATE businesses SET opens_at = '11:00:30' WHERE id = (SELECT b1 FROM ids)$q$);

CALL pg_temp.expect_ok($l$a discard that removes stock is accepted$l$, $q$INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ((SELECT i1 FROM ids), -10, 'discard', '2026-11-01')$q$);
CALL pg_temp.expect_ok($l$a correction that adds stock is accepted$l$, $q$INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ((SELECT i1 FROM ids), 25, 'correction', '2026-11-01')$q$);
CALL pg_temp.expect_ok($l$a sale in its own business is accepted$l$, $q$INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ((SELECT b2 FROM ids), (SELECT m2 FROM ids), (SELECT up2 FROM ids), '2026-11-01', 2, 150)$q$);
CALL pg_temp.expect_ok($l$the same name in another business is accepted$l$, $q$INSERT INTO ingredients (business_id, name, unit) VALUES ((SELECT b2 FROM ids), 'chicken', 'g')$q$);
CALL pg_temp.expect_ok($l$a Monday-to-Sunday week summary by Claude is accepted$l$, $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'week', '2026-11-02', '2026-11-08', '{}', 'x', 'llm', 'claude-haiku-5-5', NULL)$q$);
CALL pg_temp.expect_ok($l$a February month summary is accepted$l$, $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b1 FROM ids), 'month', '2026-02-01', '2026-02-28', '{}', 'x', 'template', NULL, 'daily_limit')$q$);
CALL pg_temp.expect_ok($l$the same day summarised for another business is accepted$l$, $q$INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, model, fallback_reason) VALUES ((SELECT b2 FROM ids), 'day', '2026-11-01', '2026-11-01', '{}', 'x', 'template', NULL, 'api_error')$q$);
CALL pg_temp.expect_ok($l$a failed login is recorded$l$, $q$INSERT INTO login_failures (login, failures, last_failed_at) VALUES ('ann', 1, now())$q$);
CALL pg_temp.expect_ok($l$closing after midnight is accepted$l$, $q$UPDATE businesses SET opens_at = '17:00', closes_at = '01:00', closing_window_minutes = 60 WHERE id = (SELECT b2 FROM ids)$q$);
CALL pg_temp.expect_error($l$two failure rows for the same login$l$, '23505', $q$INSERT INTO login_failures (login, failures, last_failed_at) VALUES ('ann', 2, now())$q$);

SELECT count(*) || ' tests passed' AS result FROM results;
SELECT label FROM results ORDER BY n;

ROLLBACK;
