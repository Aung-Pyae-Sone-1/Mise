# Mise

Restaurant inventory web app that learns how much of each ingredient every menu item really uses, then shows cost, waste and expiry alerts.

Status: in development. Phase 1 (database) and Phase 2 (recipe learning, forecast and the ML service) are built; next is the backend.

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

## ML service (recipe learning and forecast)

Python in `/ml`: a notebook that builds and grades the method, and a small FastAPI service that wraps it. The service never touches the database. The web app will send it rows as JSON and get results back.

### How recipes are learned

For each ingredient and each day, the real use is worked out from the stock records: yesterday's count + deliveries + adjustments (negative when stock is thrown away or lost) − today's count. Then, for each ingredient on its own, non-negative least squares (`scipy.optimize.nnls`) finds the quantity per serving of each menu item that best explains the daily use from daily sales, and never returns a negative quantity. The first day has no yesterday, so 55 of the 56 days are used.

Known limits: dishes that always sell together cannot be told apart, and too few days of data gives noisy numbers.

### Results on the demo data

The demo data has known true recipes (`data/answer_key.json`), so the result can be graded.

| Check | Result |
|---|---|
| Real use ÷ recipe use before learning (ribeye beef, minced beef, pancetta) | 1.07 / 1.15 / 1.20; every other ingredient within 0.5% of 1.00 |
| Hidden over-portions found (true → learned) | Ribeye 300 g beef +12% → +13.2%; Bolognese minced beef +15% → +11.9%; Carbonara pancetta +20% → +19.7% |
| Error over the 28 real recipe rows | mean 3.3%, worst 9.4% |
| False rows (true quantity is 0, learned above 0.5) | 13 |
| Forecast error per item per day, last 14 days | 20.7%, against 29.5% for a plain average; the best possible with this noise is about 19.9% |

Two weaknesses to know about. The 200 g ribeye is learned about 4% too low, because its sales rise and fall with the 300 g steak, which makes the two hard to separate. The service also returns every non-zero value (66 rows for 28 real recipes), so a noise cutoff is needed before the app saves learned quantities.

### Forecast

Tomorrow's sales of an item = the average of the same weekday (holidays left out) × a holiday factor estimated from the history (1.32 on the demo data; the generator used 1.30). Thai public holidays come from the `holidays` package. Ingredient needs are the item forecast × the recipes.

### Run it locally

You need Python 3 and the database from the section above (the notebook reads it; the API and tests do not).

```
cd ml
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest                                   # 22 tests
uvicorn app.main:app --reload            # API on http://127.0.0.1:8000, interactive docs at /docs
jupyter lab                              # open 01_recipe_learning.ipynb (needs DATABASE_URL in the root .env)
```

### Endpoints

| Endpoint | Input | Output |
|---|---|---|
| `GET /health` | none | `{"status": "ok"}` |
| `POST /learn-recipes` | daily actual usage per ingredient, daily sales per item | `recipes`: learned quantity per serving for each ingredient and item; `fits`: days used and typical daily miss per ingredient |
| `POST /forecast` | sales history, recipes, `horizon_days` (1 to 60, default 7) | the `holiday_factor` used, and for each future day: whether it is a holiday, forecast sales per item and forecast need per ingredient |

The service refuses bad data with a 422 and a plain message: fewer than 28 days of usage to learn or fewer than 14 days of sales to forecast, missing days, duplicate rows, negative or non-numeric values. I also posted the notebook's data to the running API and compared the answers with the notebook's own; they agree to within 0.001.
