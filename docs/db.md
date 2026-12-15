# Database

PostgreSQL 16 with hand-written SQL migrations. There is no ORM: the web app uses the `pg` driver with parameterised queries only.

Setup is in the [README](../README.md#1-database).

## Migrations

`db/migrate.js` applies `db/migrations/*.sql` in order, each file in its own transaction. It records each file with a checksum in `schema_migrations` and skips files it has already applied.

It also:
- refuses to run without `DATABASE_URL`;
- takes a lock, so two runners cannot collide;
- stops with an error if an applied file was edited.

An applied migration is never edited; a change gets a new numbered file.

**Migrations on the live database.** Every automatic deploy runs `node migrate.js` on Neon *before* the new code goes live, and the old code keeps serving while the new version is checked, or for good if a check fails. So every migration must also work with the code that is already running ("expand and contract"):
- **Expand first:** add new tables, new columns that are nullable or have a default, new views or functions. The old code simply does not use them.
- **Contract later:** drop or rename a column or table only in a later deploy, after no running code uses it any more. A rename is: add the new column, write both, switch the reads, then drop the old one.
- **No `CREATE INDEX CONCURRENTLY`** and other statements that cannot run inside a transaction: the runner puts each file in one.
- Running the runner twice is safe: it skips applied files, and its lock makes a second runner (the nightly reset, say) wait.

| File | What it adds | Phase |
|---|---|---|
| `001_init` | `businesses`, `users` | 1 |
| `002_inventory` | `ingredients`, `ingredient_batches`, `stock_counts` | 1 |
| `003_menu` | `menu_items`, `recipes` | 1 |
| `004_sales` | `uploads`, `sales`, `sales_summaries` | 1 |
| `005_audit_log` | `audit_log` | 1 |
| `006_indexes` | Indexes: sales by day, batches by expiry, counts by time, foreign keys | 1 |
| `007_users_username` | Login by username | 1 |
| `008_stock_adjustments` | `stock_adjustments` (discard, loss, correction) | 1 |
| `009_business_integrity` | Composite foreign keys that keep each business's rows apart | 1 |
| `010_sales_unit_price` | `sales.unit_price` (price at the time of sale) | 1 |
| `011_hardening` | Case-insensitive unique logins, a recipe needs a quantity, no default delivery date, more indexes | 1 |
| `012_login_failures` | `login_failures` for the wrong-password limit | 3 |
| `013_batch_source` | `ingredient_batches.source` (`delivery` or `correction`) | 3 |
| `014_business_hours` | Opening hours, closing window, `business_day()` functions | 3 |
| `015_daily_usage_view` | View `v_daily_usage` | 3 |
| `016_ingredient_names_lowercase` | Ingredient names in lower case, so "Basil" and "basil" cannot be two ingredients. It stops with a message if two names of one business differ only in capitals | 4 |
| `017_menu_item_cost_view` | View `v_menu_item_cost`: cost and margin of one serving of each dish | 5 |
| `018_sales_summaries_per_period` | `sales_summaries` rebuilt per period (day, week, month) and `llm_usage` for the daily Claude limit | 6 |

## Tables

| Group | Tables |
|---|---|
| People | `businesses` (with opening hours), `users` (owner and staff roles), `login_failures` |
| Stock | `ingredients`, `ingredient_batches` (one row per delivery, with its own expiry date), `stock_counts` (history used to learn recipes), `stock_adjustments` (stock thrown away, lost or corrected) |
| Menu | `menu_items`, `recipes` (a typed-in quantity and a learned quantity per ingredient) |
| Sales | `uploads`, `sales`, `sales_summaries` (one AI or template summary per day, week or month), `llm_usage` (Claude calls per day) |
| History | `audit_log` (the change history: who changed what) |

## Design choices

- `NUMERIC` for money and quantities, never float.
- Identity primary keys (`BIGINT GENERATED ALWAYS AS IDENTITY`).
- Soft deletes (`active = false`) for ingredients, menu items and users.
- `ON DELETE` rules chosen per relation: owned children cascade; anything tied to sales or history blocks the delete.
- Links between rows of one business carry `business_id` in a composite foreign key, so the database itself refuses a recipe that mixes two businesses.
- Logins and emails are unique regardless of capital letters.
- Ingredient names are stored in lower case (`CHECK (name = lower(name))`); the pages show them with a capital first letter.
- Delivery dates are always supplied by the app (the business day, below), because the database clock runs in UTC.
- A correction batch (`source = 'correction'`) never has an expiry date.

## Business day (migration 014)

Each business has an opening time, a closing time and a closing window (default 11:00, 22:00 and 60 minutes). Staff upload sales and count stock during the window.

The business day ends at midnight, or at the end of the closing window if that is later. So with a window of 00:30–01:30, the day ends at 01:30, and a count at 01:00 still belongs to the day before. Times are Bangkok time.

The rule is written once, as SQL functions that the app and the views call:

| Function | Returns |
|---|---|
| `business_day(business_id, moment)` | The business day a moment belongs to |
| `business_day_start(business_id, day)` | The moment that business day starts |

The table checks that the times are whole minutes and different, the window is 15 to 180 minutes, and the window ends before the next opening.

## Daily usage view (migration 015)

`v_daily_usage` gives how much of each ingredient really left the shelf each business day:

```
actual_use = yesterday's count + deliveries + discards and losses (negative) − today's count
```

- Correction adjustments and correction batches are left out. A count lower than the batches makes a negative correction every evening, so counting it would cancel out the cooking.
- If an ingredient is counted twice in one business day, the latest count is used.
- A day without a count on both that day and the day before has no row.
- It uses `DISTINCT ON` for the latest count, `lag()` to put yesterday's count next to today's, and two lateral joins for deliveries and removals.

On the demo data it returns the same 825 rows as the notebook's usage table, with identical values.

Known limits: a real bookkeeping mistake looks like cooking, and a delivery or discard entered after that day's count is still counted for that day.

## Cost per dish view (migration 017)

`v_menu_item_cost` gives the cost and margin of one serving of each dish:

```
recipe cost = sum of (typed-in amount            × cost per unit)
real cost   = sum of (learned amount, else typed × cost per unit)
margin      = menu price − real cost
```

- **Real cost** uses what recipe learning found the kitchen really uses, and the typed-in amount where it found nothing.
- If **any** ingredient of the dish has no cost per unit, both costs and the margin are empty and that ingredient is named in `missing_cost`. A total that quietly skipped an ingredient would make the dish look cheaper than it is.
- A dish with no recipe lines has no costs.
- Money is rounded to satang only at the end, so rounding never adds up.
- It is a view because it has no date range: the menu list and the dish page read the same numbers.

Known limit: an ingredient that a dish stopped using still counts at its typed-in amount until the owner removes it from the recipe.

The report queries that take a period (waste, sales) are not views but query functions with parameters; see [backend.md](backend.md#reports).

## Sales summaries (migration 018)

A sales summary belongs to a **period**, not to one upload: the newest day, a finished Monday-to-Sunday week, or a finished calendar month. The old `sales_summaries` from `004` hung on `upload_id` and was never written to by the app, so `018` replaces it. It first **stops with a message if the old table holds any row**, so nothing is thrown away without a person deciding to.

| Column | Rule |
|---|---|
| `kind`, `period_start`, `period_end` | A CHECK per kind: a day is one date; a week starts on a Monday and has 7 days; a month runs from the 1st to its last day. `UNIQUE (business_id, kind, period_start)` |
| `stats_json` | Exactly the facts the text was written from (what Claude was sent) |
| `source`, `model`, `fallback_reason` | Claude's text names its `model`; a template names why Claude was not used (`no_api_key`, `daily_limit`, `api_error`, `number_check`). A CHECK refuses a row that is half one and half the other |

The period CHECK uses `extract(isodow …)`, `extract(day …)` and `date + interval`, never `date_trunc` on a date: that returns a timestamp *with time zone*, so its answer would depend on the session's time zone.

`llm_usage (business_id, day, calls)`, one row per business per business day, counts Claude calls for the limit of 30 a day. It is counted up with one atomic upsert (see [backend.md](backend.md#sales-summaries)).

`audit_log` is read with keyset paging on its index `(business_id, at)` ([backend.md](backend.md#change-history)).

## Constraint tests

Run from `db/`, with `DATABASE_URL` loaded in the terminal (see the [README](../README.md#set-up-locally)):

```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests.sql
```

`db/tests.sql` runs 72 checks. Invalid data must be refused (negative quantities, bad roles, duplicate names, rows linking two businesses, bad opening hours, an ingredient name with a capital letter, a correction batch with an expiry date, a week summary that does not start on a Monday, a template summary without its reason, two Claude-call rows for one day, and so on) and valid data must be accepted. Each refusal is checked for the right kind of error, so a test cannot pass for the wrong reason. The script stops with `TEST FAILED` if anything unexpected happens, and rolls everything back.

## Demo data (synthetic)

`data/generate.py` makes an Italian bistro in Bangkok (prices in baht, Thai public holidays), with 11 menu items, 15 ingredients and 56 days of sales ending yesterday. It also simulates deliveries, expiry dates, daily stock counts and discarded or lost stock, with planted problems: some dishes use more than their recipe says, and some ingredients are expired, expiring soon or low.

It writes three files:
- `db/seeds/001_demo.sql`: the seed;
- `data/sample_sales.csv`: one day of sales to try the upload;
- `data/answer_key.json`: the true recipes, used only to grade recipe learning.

Loaded seed: 1 business, 2 users, 15 ingredients, 11 menu items, 28 recipe rows, 178 batches, 840 stock counts, 9 stock adjustments, 56 uploads, 612 sales. The committed seed covers 18 October to 12 December 2026.

### Nightly reset of the live demo

The live database is rebuilt every night, so its dates, expiry alerts and forecast stay current and visitors' changes are undone. `.github/workflows/reset-demo.yml` runs at 03:17 Bangkok (20:17 UTC, not on the hour, when GitHub is busiest and may drop scheduled runs; GitHub runs schedules in UTC, and only from `main`) and can also be started by hand from the Actions tab:

1. `generate.py --end` yesterday in Bangkok (`TZ=Asia/Bangkok`, because the runner's clock is UTC). The new data is made before the database is touched.
2. `node migrate.js`, in case a new migration came with the code.
3. `db/reset_demo.sql`, in **one transaction**: `TRUNCATE businesses, login_failures RESTART IDENTITY CASCADE` (every business table goes with `businesses`; `schema_migrations` stays), then the new seed. If anything fails, nothing changes and the old demo data stays. The seed's own `BEGIN` prints one harmless warning, "there is already a transaction in progress", and its `COMMIT` commits everything together.

The database address is the secret `DEMO_DATABASE_URL_DIRECT` of the GitHub environment `production`, which only `main` may use: Neon's direct connection, because the migration runner holds a session lock. The first load on Neon was done by hand with the same script, because scheduled jobs only run from `main`; see [deployment.md](deployment.md#first-data-load). The reset also clears the Claude limit and any blocked login, and gives the live site numbers that differ a little from this file (holidays fall on other days of the window).

## Index check

`sales (business_id, sold_on)` has an index for the "sales per day in the last week" query. `db/explain_demo.sql` loads 500,000 temporary rows and runs `EXPLAIN (ANALYZE, BUFFERS)` with and without the index, inside a transaction that is rolled back:

| | With index | Without index |
|---|---|---|
| Plan | Index Scan | Parallel Seq Scan |
| Execution time | 0.085 ms | 20.2 ms |
| Pages read | 7 | 5,139 |

That is about 240 times faster. Pages read are the `Buffers` at the top of each plan (planning not counted); all of them were already in memory (`shared hit`), so these are warm timings on a laptop. Reproduce it with `psql "$DATABASE_URL" -f explain_demo.sql` from `db/`.

## Schema diagram

The 15 tables after migration `018` (`schema_migrations` is left out). Only the key columns are shown; every column and constraint is in `db/migrations/`. Every business table carries `business_id`, and links between rows of one business use composite foreign keys, so the database refuses a row that mixes two businesses.

```mermaid
erDiagram
    businesses ||--o{ users : "has"
    businesses ||--o{ ingredients : "has"
    businesses ||--o{ menu_items : "has"
    businesses ||--o{ uploads : "has"
    businesses ||--o{ sales : "has"
    businesses ||--o{ sales_summaries : "has"
    businesses ||--o{ llm_usage : "has"
    businesses ||--o{ audit_log : "has"
    ingredients ||--o{ ingredient_batches : "delivered as"
    ingredients ||--o{ stock_counts : "counted in"
    ingredients ||--o{ stock_adjustments : "changed by"
    ingredients ||--o{ recipes : "used in"
    menu_items ||--o{ recipes : "made with"
    menu_items ||--o{ sales : "sold as"
    uploads ||--o{ sales : "contains"
    users ||--o{ uploads : "uploaded"

    businesses {
        bigint id PK
        text name
        time opens_at
        time closes_at
        int closing_window_minutes
    }
    users {
        bigint id PK
        bigint business_id FK
        text username "unique, any case"
        text email "unique, any case"
        text password_hash
        text role "owner or staff"
        boolean active
    }
    ingredients {
        bigint id PK
        bigint business_id FK
        text name "lower case, unique per business"
        text unit "g, ml or pcs"
        numeric cost_per_unit
        numeric min_level
        numeric max_level
        boolean active
    }
    ingredient_batches {
        bigint id PK
        bigint ingredient_id FK
        numeric qty_received
        numeric qty_remaining
        date received_at
        date expires_at
        text source "delivery or correction"
    }
    stock_counts {
        bigint id PK
        bigint ingredient_id FK
        numeric counted_qty
        timestamptz counted_at
        bigint counted_by FK
    }
    stock_adjustments {
        bigint id PK
        bigint ingredient_id FK
        numeric qty_change
        text reason "discard, loss or correction"
        date adjusted_on
    }
    menu_items {
        bigint id PK
        bigint business_id FK
        text name "unique per business"
        numeric price
        boolean active
    }
    recipes {
        bigint id PK
        bigint business_id FK
        bigint menu_item_id FK
        bigint ingredient_id FK
        numeric manual_qty "typed in"
        numeric learned_qty "from recipe learning"
    }
    uploads {
        bigint id PK
        bigint business_id FK
        bigint uploaded_by FK
        text filename
        date period_start
        date period_end
    }
    sales {
        bigint id PK
        bigint business_id FK
        bigint menu_item_id FK
        bigint upload_id FK
        date sold_on
        int quantity
        numeric unit_price "price at the time of sale"
    }
    sales_summaries {
        bigint id PK
        bigint business_id FK
        text kind "day, week or month"
        date period_start
        jsonb stats_json
        text summary_text
        text source "llm or template"
    }
    llm_usage {
        bigint business_id PK
        date day PK
        int calls
    }
    audit_log {
        bigint id PK
        bigint business_id FK
        bigint user_id FK
        text entity
        text field
        text old_value
        text new_value
        timestamptz at
    }
    login_failures {
        text login PK
        int failures
        timestamptz last_failed_at
    }
```

## Example SQL queries

Four queries from the app, copied as they run. Each one shows a technique; the files they come from hold the full context.

### 1. Daily usage: a view with a window function

What really left the shelf each day: yesterday's count + deliveries + discards and losses − today's count. `lag()` puts yesterday's count next to today's. From `db/migrations/015_daily_usage_view.sql` (shortened: the `DISTINCT ON` step that keeps the latest count per day is left out).

```sql
paired AS (
  SELECT business_id, ingredient_id, day,
         lag(counted_qty) OVER w AS start_stock,
         lag(day)         OVER w AS previous_day,
         counted_qty              AS end_stock
    FROM counts
  WINDOW w AS (PARTITION BY ingredient_id ORDER BY day)
)
SELECT p.business_id, p.ingredient_id, p.day,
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
```

### 2. Waste report: CTEs, `FILTER` and window totals

One statement in named steps: usage, expected use from the recipes, over-use, and stock thrown away or lost. The totals are window sums over the rounded rows, so the rows on screen always add up to the total. From `web/lib/queries/waste.ts` (shortened to the waste step and the final select).

```sql
removed AS (
  SELECT a.ingredient_id,
         COALESCE(-sum(a.qty_change) FILTER (WHERE a.reason = 'discard'), 0) AS thrown_away,
         COALESCE(-sum(a.qty_change) FILTER (WHERE a.reason = 'loss'), 0)    AS lost
    FROM stock_adjustments a
    JOIN ingredients i ON i.id = a.ingredient_id
   WHERE i.business_id = $1 AND a.adjusted_on BETWEEN $2 AND $3 AND a.reason IN ('discard', 'loss')
   GROUP BY a.ingredient_id
)
...
SELECT lines.*,
       thrown_cost + lost_cost AS waste_cost,
       COALESCE(sum(thrown_cost + lost_cost) OVER (), 0) AS waste_total,
       COALESCE(sum(difference_cost) OVER (), 0) AS over_use_total
  FROM lines
 ORDER BY ingredient;
```

### 3. Forecast history: gaps and islands

The forecast needs the latest unbroken run of sales days. In an unbroken run, `day − row_number()` stays the same; after a gap it jumps, so that value names each run. From `web/lib/queries/forecast.ts`.

```sql
WITH days AS (
  SELECT DISTINCT s.sold_on AS day
    FROM sales s
    JOIN menu_items m ON m.id = s.menu_item_id AND m.business_id = $1 AND m.active
   WHERE s.business_id = $1
), islands AS (
  SELECT day, day - (row_number() OVER (ORDER BY day))::int AS island FROM days
), latest AS (
  SELECT min(day) AS first_day, max(day) AS last_day
    FROM islands
   WHERE island = (SELECT island FROM islands ORDER BY day DESC LIMIT 1)
)
SELECT greatest(first_day, last_day - ($2::int - 1)) AS first_day, last_day,
       last_day - greatest(first_day, last_day - ($2::int - 1)) + 1 AS days
  FROM latest
 WHERE last_day IS NOT NULL;
```

### 4. The daily Claude limit: one atomic upsert

Books one Claude call for today, but only while the business is under its limit. Two requests at the same moment cannot both take the last call: the row lock of `ON CONFLICT` makes them take turns, and `RETURNING` gives a row only when a call was booked. From `web/lib/queries/summaries.ts`.

```sql
INSERT INTO llm_usage (business_id, day, calls)
VALUES ($1, business_day($1, now()), 1)
ON CONFLICT (business_id, day) DO UPDATE SET calls = llm_usage.calls + 1
 WHERE llm_usage.calls < $2
RETURNING calls;
```

The index check above shows a fifth: `EXPLAIN (ANALYZE, BUFFERS)` before and after an index.
