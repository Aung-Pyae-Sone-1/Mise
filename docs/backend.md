# Backend (web API)

The API of the Next.js app in `web/`: route handlers under `web/app/api/`, with all SQL in `web/lib/queries/`.

Built in Phase 3, extended in Phase 4 (two routes for the pages, two fixes) and Phase 5 (report queries, no new routes), on the database from [db.md](db.md) and the ML service from [ml.md](ml.md). Setup is in the [README](../README.md#4-web-app).

## Code layout

| Path | Contents |
|---|---|
| `lib/db.ts` | One `pg` connection pool and `withTransaction()` |
| `lib/queries/` | Typed query functions, one file per table group. Route handlers never build SQL. Phase 5 added `periods.ts`, `costs.ts`, `waste.ts` and `sales.ts` for the reports |
| `lib/auth/` | Login check, wrong-password limit, permissions table, `requireUser()` |
| `lib/validate.ts`, `lib/schemas.ts` | Request body size limits and Zod schemas |
| `lib/csv.ts`, `lib/sales-csv.ts` | CSV parser and sales file checks |
| `lib/ml.ts`, `lib/learning.ts` | ML service call and the noise cutoff |
| `auth.ts` | Auth.js setup |
| `app/api/` | Route handlers |
| `tests/` | Vitest tests |

## Database access

- Pure SQL with `pg`, no ORM. **Parameterised queries only** (`$1, $2`); user input is never joined into a SQL string.
- Postgres `DATE` values stay text (`2026-11-28`), so no time zone can shift them. `NUMERIC` values stay text, so no money is rounded by JavaScript.
- Every change that touches more than one row runs in one transaction (`withTransaction`): all of it is saved, or none of it.

## Login

- Auth.js v5 (`next-auth`, pinned to `5.0.0-beta.32`, because v5 is still a beta) with the Credentials provider. Passwords are checked with bcrypt.
- Sessions are JWT cookies, valid for 12 hours, holding only the user's id. `AUTH_SECRET` signs them.
- An unknown username is still checked against a dummy hash, so the answer takes the same time and does not reveal which names exist.
- **Wrong-password limit:** after 5 wrong tries (each within 15 minutes of the last), that login name is blocked for 15 minutes, even with the right password. Unknown names are counted too. Known limit: someone can block a real user for 15 minutes on purpose.

## Roles and checks

Every API route starts with `requireUser(action)`. It reads the user's role and `active` flag from the database on **every request**, so a disabled account is blocked at once, not when its cookie expires.

| Answer | Meaning |
|---|---|
| 401 | Not logged in, or the account is disabled |
| 403 | Logged in, but the role may not do this |
| 404 | The row does not exist **or belongs to another business** |

Every query filters by the user's `business_id`. Another business's row answers 404, never 403, so ids reveal nothing.

The permissions table lives in one file, `lib/auth/permissions.ts`:

| Action | Owner | Staff |
|---|---|---|
| `viewDashboard`: read stock, menu, uploads, hours, closing status | Yes | Yes |
| `editInventory`: ingredients, deliveries, stock counts, cost per unit | Yes | Yes |
| `recordDiscard`: discard or loss | Yes | Yes |
| `uploadSales` | Yes | Yes |
| `deleteUpload`: delete or replace an upload | Yes | No |
| `editMenu`: menu items, recipes, recipe learning | Yes | No |
| `editSettings`: opening hours and closing window | Yes | No |
| `viewReports`: cost, margin, waste and sales (pages only, see [Reports](#reports)) | Yes | No |
| `manageTeam` (no routes yet) | Yes | No |

## Request checks

- Bodies are checked with Zod. Unknown fields are refused (`.strict()`), so a request cannot set fields like `business_id` or `role` itself.
- Body size limit: 64 KB, or 2 MB for sales uploads. Larger bodies are stopped while reading, with a 413.
- Ids must be positive whole numbers; anything else is a 404.
- Database rule errors become clear answers: a duplicate name is 409, a broken check is 400. Any other error is a plain 500, and the details go to the server log only.

## Routes

| Route | Methods | Permission |
|---|---|---|
| `/api/health` | GET | Public |
| `/api/auth/[...nextauth]` | GET, POST | Public (Auth.js sign in and out) |
| `/api/me` | GET | Anyone logged in |
| `/api/ingredients` | GET / POST | viewDashboard / editInventory |
| `/api/ingredients/[id]` | GET / PATCH | viewDashboard / editInventory |
| `/api/ingredients/[id]/batches` | GET / POST | viewDashboard / editInventory |
| `/api/batches/[id]` | DELETE | editInventory |
| `/api/ingredients/[id]/counts` | GET / POST | viewDashboard / editInventory |
| `/api/ingredients/[id]/adjustments` | GET / POST | viewDashboard / recordDiscard |
| `/api/menu-items` | GET / POST | viewDashboard / editMenu |
| `/api/menu-items/[id]` | GET / PATCH | viewDashboard / editMenu |
| `/api/menu-items/[id]/recipe` | GET | viewDashboard |
| `/api/menu-items/[id]/recipe/[ingredientId]` | PUT, DELETE | editMenu |
| `/api/recipes/learn` | POST | editMenu |
| `/api/uploads` | GET / POST | viewDashboard / uploadSales |
| `/api/uploads/preview` | POST | uploadSales |
| `/api/uploads/[id]` | GET / PUT, DELETE | viewDashboard / deleteUpload |
| `/api/settings/hours` | GET / PUT | viewDashboard / editSettings |
| `/api/closing-status` | GET | viewDashboard |
| `/api/expiring` | GET | viewDashboard (batches expiring within 7 days) |
| `/api/recipe-drift` | GET | viewDashboard (dish lines more than 10% over the recipe, in one request) |

## Ingredients, deliveries and menu

- An ingredient's name is stored in lower case (the API lowers it, the database checks it), so "Basil" and "basil" cannot both exist.
- An ingredient's unit (g, ml, pcs) cannot change after it is created, because old quantities would mean something else.
- A change to the cost per unit is written to `audit_log`, since staff may change it.
- A delivery (batch) starts full. Without a unit cost, the ingredient's cost is used.
- A delivery can be deleted only on the day it was received and while nothing has been taken from it. A correction batch (made by a stock count) can never be deleted, because that would rewrite the count's history (409).
- A recipe line has a typed-in quantity and a learned quantity. Removing the typed-in quantity keeps the line if a learned value exists, otherwise deletes it.

## Opening hours and closing status

- The owner sets opening time, closing time and the closing window. The business day rule is in SQL (see [db.md](db.md#business-day-migration-014)).
- `GET /api/closing-status` tells the screen whether the closing window is before, open or after, whether today's sales are uploaded, and how many ingredients are counted (for example 9 of 15). The pages use it for the closing popup and banner ([frontend.md](frontend.md#closing-reminder)). It is a reminder only, never a lock.

## Stock rules

Every stock change (count, discard, loss) first locks the ingredient row (`SELECT … FOR UPDATE`), so two people changing the same ingredient take turns instead of overwriting each other.

**Expired stock counts as gone.** A batch can be used on its expiry date; from the next day it no longer counts. The next count or discard of that ingredient writes the leftover off as a `discard`, in the same transaction.

**A stock count** that disagrees with the batches makes a `correction`:
- Count lower: a negative correction, and batches are reduced first-expired-first-out (one SQL statement with a window function).
- Count higher: a positive correction and a correction batch with no expiry date. Refused if the difference is more than the larger of 5% of the recorded stock or 50 g/ml (2 pcs).

**A discard or loss** reduces the batches first-expired-first-out and writes the adjustment, in one transaction. More than the stock on record is refused.

## Sales CSV upload

Format: `date, item_name, quantity`, optional `price`, columns in any order. The parser follows RFC 4180, so quoted names with commas (`"House Red, glass"`) work.

1. **Preview** (`POST /api/uploads/preview`): checks every row and saves nothing. Errors come with their row number. Unknown item names get up to 3 suggestions. It warns if another upload already covers the same days.
2. **Import** (`POST /api/uploads`): the server checks everything again, then saves the upload and all its sales in one transaction.

- A name matches an active menu item ignoring capitals and extra spaces. Other names need a choice from the person uploading.
- Rows with quantity 0 are skipped. Future dates, bad dates, non-whole quantities and bad prices are errors.
- Limits: 5000 rows and 2 MB.
- `sales.unit_price` is the CSV price, otherwise the menu price at import.
- Replace (`PUT`, owner only) keeps the upload's id and swaps its sales. Delete removes the upload with its sales.

## Recipe learning

`POST /api/recipes/learn` (owner only) sends the daily usage view and daily sales to the ML service, keeps learned values that pass the 5% noise cutoff, and saves them in one transaction. Details and results are in [ml.md](ml.md#used-by-the-web-app).

## Reports

Added in Phase 5 for the money pages: cost and margin per dish, the waste report and the owner's dashboard. The pages are in [frontend.md](frontend.md#reports-and-dashboard).

**No new API routes.** Phase 5 only reads, and pages read through the query functions on the server, so a route would be code with no caller. The pages check `viewReports` themselves (owner only), and the queries have their own tests.

**Periods** (`periods.ts`): the last 7 or 28 days, **ending on the last day with uploaded sales**. Sales arrive once a day at closing, so a period ending "today" would show a fake drop every afternoon. `?days=` accepts only 7 or 28 (`lib/period.ts`).

**Cost and margin per dish** (`costs.ts`) read the view `v_menu_item_cost` ([db.md](db.md#cost-per-dish-view-migration-017)). For one dish in a period it also gives:
- servings sold and sales (quantity × the price on the day of the sale);
- **over-use in baht**: servings × (real cost − recipe cost), negative when the kitchen uses less;
- the ingredients used, estimated as servings × the real amount, in whole g, ml or pcs.

**Waste report** (`waste.ts`): one SQL statement in named steps (CTEs). Two categories, never added together:

| Category | Rule |
|---|---|
| **Waste** | Stock thrown away (`discard`, mostly expired) + stock lost (`loss`) in the period. Recorded facts |
| **Over-use** | Actual use (`v_daily_usage`) − expected use (servings × typed-in recipe). Raw numbers with their sign; the total is net |

- Expected use counts **only the days that have a usage row** (a count on that day and the day before), so a day without a count never looks like the kitchen used less.
- `correction` adjustments are never added: a count lower than the records already shows up as higher actual use.
- Baht = quantity × the ingredient's current cost per unit. An ingredient without a cost is named, shown in quantities, and left out of the baht totals.
- The totals come from window functions (`sum() OVER ()`) over the same rounded numbers the rows show, so the rows always add up to the total.

On the committed demo data (all 55 usable days): waste ฿7,141.92 (minced beef ฿5,076.92, parmesan ฿1,190, mascarpone ฿875) and net over-use +฿32,539.33, mostly ribeye beef +6.9%, pancetta +20.2% and minced beef +14.5%. Every other ingredient is between −0.4% and +0.6%.

**Sales** (`sales.ts`), all as sales revenue = quantity × the price on the day of the sale:

| Function | What it gives | SQL |
|---|---|---|
| `salesSummary()` | The last 7 days against the 7 days before, with the change in % | `generate_series` for the two periods, `lag()` to compare them |
| `dailySales()` | Sales per day, 0 for days without sales | `generate_series` of days, `LEFT JOIN` |
| `weeklyDishSales()` | Sales per dish per week, Monday to Sunday: this week (so far) and the 4 before, with a total per week | `date_trunc('week')`, `sum() OVER (PARTITION BY week)`, sorted by the latest week |

Every dish on the menu is listed, even with no sales; a dish taken off the menu only if it sold in those weeks.

Each rule above was checked by breaking it on purpose and watching a test fail. Where a rule has two guards (other businesses' rows, corrections), both guards were removed together.

## Tests

```
cd web
npm test              # 345 tests (backend and frontend together)
npm run typecheck
npm run lint
```

- Vitest against the real database in `.env.local` (migrations and demo seed needed). Each test file builds two small test businesses, A and B, and removes them afterwards. Business B exists to prove that A can never see or change its rows.
- Auth.js and the ML service are replaced by stand-ins, so tests can log in as any user and never call the real service.
- `tests/forbidden-actions.test.ts` finds every API route on disk and checks each one as logged out, disabled, staff and owner against a list of rules. A new route without a rule fails the test by name.
- Each step's tests were checked by breaking the code on purpose and watching them fail.
