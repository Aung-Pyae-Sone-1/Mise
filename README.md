# Mise

Restaurant inventory web app that learns how much of each ingredient every menu item really uses, then shows cost, waste and expiry alerts.

Status: in development. Phase 1 (database) is built; next is recipe learning.

## Database

PostgreSQL 16 with hand-written SQL migrations. There is no ORM; the app will use the `pg` driver with parameterised queries only.

### Run it locally

You need Docker, Node and `psql`.

```
cp .env.example .env            # then set a real password (the file is git-ignored)
docker compose up -d            # Postgres in the container "mise_db" on port 5433
cd db
npm install
npm run migrate                 # applies db/migrations/*.sql, each in its own transaction
```

The runner records each file (with a checksum) in `schema_migrations` and skips files it has already applied. It refuses to run without `DATABASE_URL`, takes a lock so two runners cannot collide, and stops with an error if an applied migration file was edited. An old migration is never edited; a change gets a new numbered file.

### Tables

| Group | Tables |
|---|---|
| People | `businesses`, `users` (owner and staff roles) |
| Stock | `ingredients`, `ingredient_batches` (one row per delivery, with its own expiry date), `stock_counts` (history used to learn recipes), `stock_adjustments` (stock thrown away, lost or corrected, so it is not mistaken for cooking) |
| Menu | `menu_items`, `recipes` |
| Sales | `uploads`, `sales` (each row keeps the price at the time of sale), `sales_summaries` |
| History | `audit_log` |

Design choices: `NUMERIC` for money and quantities (never float), identity primary keys, soft deletes (`active = false`) for ingredients, menu items and users, and `ON DELETE` rules chosen per relation (children cascade; anything tied to sales or history blocks the delete). Links between rows of one business carry `business_id` in a composite foreign key, so the database itself refuses a recipe that mixes two businesses. Logins are unique regardless of capital letters. Delivery dates are always supplied by the app, because the database clock runs in UTC.

### Constraint tests

```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests.sql        # run from /db
```

`db/tests.sql` runs 42 checks: invalid data that must be refused (negative quantities, bad roles, duplicate names, rows linking two businesses, and so on) and valid data that must be accepted. Each refusal is checked for the right kind of error, so a test cannot pass for the wrong reason. The script stops with `TEST FAILED` if anything unexpected happens, lists the passed checks at the end, and rolls everything back.

### Demo data (synthetic)

All demo data is **synthetic**, made by `data/generate.py`. It is an Italian bistro in Bangkok (prices in baht, Thai public holidays), with 11 menu items, 15 ingredients and 56 days of sales ending yesterday. It also simulates deliveries, expiry dates, daily stock counts and discarded or lost stock, with a few planted problems: some dishes use more than their recipe says, and some ingredients are expired, expiring soon or low.

```
cd data
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python generate.py                      # use --end 2026-11-28 to fix the end date
cd ../db
psql "$DATABASE_URL" -f seeds/001_demo.sql    # load into a freshly migrated, empty database
```

The generator writes three files: `db/seeds/001_demo.sql`, `data/sample_sales.csv` (one day of sales to try the upload) and `data/answer_key.json` (the true recipes, used only to test recipe learning). Demo logins: `demo_owner` / `owner123` and `demo_staff` / `staff123`.

### Index check

`sales (business_id, sold_on)` has an index for the "sales per day in the last week" query. To measure it I load 500,000 temporary rows and run `EXPLAIN (ANALYZE, BUFFERS)` with and without the index, all inside a transaction that is rolled back:

| | With index | Without index |
|---|---|---|
| Plan | Index Scan | Parallel Seq Scan |
| Execution time | 0.06 ms | 12.6 ms |
| Pages read | 41 | 4,246 |

That is about 220 times faster. Reproduce it with `psql "$DATABASE_URL" -f explain_demo.sql` from `/db`.
