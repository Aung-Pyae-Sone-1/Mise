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

The runner records each file in `schema_migrations` and skips files it has already applied. An old migration is never edited; a change gets a new numbered file.

### Tables

| Group | Tables |
|---|---|
| People | `businesses`, `users` (owner and staff roles) |
| Stock | `ingredients`, `ingredient_batches` (one row per delivery, with its own expiry date), `stock_counts` (history used to learn recipes) |
| Menu | `menu_items`, `recipes` |
| Sales | `uploads`, `sales`, `sales_summaries` |
| History | `audit_log` |

Design choices: `NUMERIC` for money and quantities (never float), identity primary keys, soft deletes (`active = false`) for ingredients, menu items and users, and `ON DELETE` rules chosen per relation (children cascade; anything tied to sales or history blocks the delete).

### Constraint tests

```
psql "$DATABASE_URL" -f tests.sql        # run from /db
```

`db/tests.sql` tries 22 invalid inserts (negative quantities, bad roles, duplicate names, expiry before delivery, and so on). Every one must fail with a constraint error. The script ends with `ROLLBACK`, so nothing is saved.

### Demo data (synthetic)

All demo data is **synthetic**, made by `data/generate.py`. It is an Italian bistro in Bangkok (prices in baht, Thai public holidays), with 11 menu items, 15 ingredients and 56 days of sales ending yesterday. It also simulates deliveries, expiry dates and daily stock counts, with a few planted problems: some dishes use more than their recipe says, and some ingredients are expired, expiring soon or low.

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
