-- Nightly reset of the LIVE demo database (run by .github/workflows/reset-demo.yml).
-- Empties every business and the wrong-password counts, then loads the demo seed
-- that the workflow has just generated (ending yesterday), all in ONE transaction:
-- if anything fails, nothing is changed and the old demo data stays.
--
-- Run from the db/ folder, after the migrations:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f reset_demo.sql
-- Never point it at a database you want to keep: it deletes every business.

\set ON_ERROR_STOP on

BEGIN;

-- Hide the 12 "truncate cascades to table ..." notices, so the log shows what matters.
SET LOCAL client_min_messages = warning;

-- CASCADE: every table that belongs to a business (users, stock, sales, summaries,
-- the Claude limit, the change history ...) is emptied with it. login_failures has
-- no business, so it is named. RESTART IDENTITY: ids start from 1 again.
-- schema_migrations is not touched, so the migrations stay applied.
TRUNCATE businesses, login_failures RESTART IDENTITY CASCADE;

-- The seed has its own BEGIN and COMMIT. Inside our transaction its BEGIN only
-- prints "WARNING: there is already a transaction in progress", and its COMMIT
-- commits the TRUNCATE and the new data together.
\ir seeds/001_demo.sql
