# Backend (web API)

The API of the Next.js app in `web/`: route handlers under `web/app/api/`, with all SQL in `web/lib/queries/`.

It uses the database from [db.md](db.md) and the ML service from [ml.md](ml.md). Setup is in the [README](../README.md#4-web-app).

## Code layout

| Path | Contents |
|---|---|
| `lib/db.ts` | One `pg` connection pool and `withTransaction()` |
| `lib/queries/` | Typed query functions, one file per table group. Route handlers never build SQL |
| `lib/auth/` | Login check, the demo login names, wrong-password limit, permissions table, `requireUser()` |
| `lib/validate.ts`, `lib/schemas.ts` | Request body size limits and Zod schemas |
| `lib/csv.ts`, `lib/sales-csv.ts` | CSV parser and sales file checks |
| `lib/ml.ts`, `lib/ml-auth.ts`, `lib/learning.ts` | ML service calls (recipe learning, forecast), the Google sign-in for those calls on Cloud Run, and the noise cutoff |
| `lib/llm.ts`, `lib/sales-summary.ts`, `lib/summary-text.ts` | The Claude call, writing a summary, and its facts, template and number check |
| `lib/forecast.ts` | Days of stock left |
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
- **Only the two demo names can log in** (`lib/auth/demo-logins.ts`): `demo_owner` and `demo_staff`, capitals ignored. Any other name is refused at once, without the database or bcrypt, and is not counted, so a flood of made-up names costs almost nothing. Remove this check before adding more accounts (the Team feature). Why, and the trade-off: [security.md](security.md#change-1-only-the-two-demo-names-can-log-in).
- A demo name with no active user is still checked against a dummy hash, so the answer takes as long as a wrong password.
- **Wrong-password limit:** after 5 wrong tries (each within 15 minutes of the last), that login name is blocked for 15 minutes, even with the right password. Known limit: someone can block a demo account for 15 minutes on purpose.
- Every response forbids being shown in a frame on another site (clickjacking protection, `headers()` in `next.config.ts`): [security.md](security.md#change-2-clickjacking-protection).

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
| `viewReports`: cost, margin, waste and sales (pages), sales summaries, change history | Yes | No |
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
| `/api/ml/wake` | POST | Public (wakes the ML service; always answers 204) |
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
| `/api/uploads/sample` | GET | uploadSales (today's sample sales file, a CSV download) |
| `/api/uploads/[id]` | GET / PUT, DELETE | viewDashboard / deleteUpload |
| `/api/settings/hours` | GET / PUT | viewDashboard / editSettings |
| `/api/closing-status` | GET | viewDashboard |
| `/api/expiring` | GET | viewDashboard (batches expiring within 7 days) |
| `/api/recipe-drift` | GET | viewDashboard (dish lines more than 10% over the recipe, in one request) |
| `/api/summaries` | POST | viewReports (write the sales summary of one period) |

## Ingredients, deliveries and menu

- An ingredient's name is stored in lower case (the API lowers it, the database checks it), so "Basil" and "basil" cannot both exist.
- An ingredient's unit (g, ml, pcs) cannot change after it is created, because old quantities would mean something else.
- Every change to an ingredient's name, cost per unit, minimum, maximum or on/off is written to `audit_log` ([Change history](#change-history)).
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

**Today's sample file** (`GET /api/uploads/sample`, owner and staff). A visitor of the live demo has no sales file of their own, so the upload page links to one. `sampleSalesForDay()` in `lib/queries/uploads.ts` copies a real day of the business: the same weekday one week earlier (a normal day for this weekday), or, if that day had no sales, the newest earlier day that had. Only dishes on the menu, with their names exactly as on the menu, so the file passes the upload checks as it is (a test runs it through `prepareUpload()`). It is dated today's business day and sent as `text/csv` with `Content-Disposition: attachment` and `Cache-Control: no-store`. No earlier sales: 404.

`toCsvLine()` in `lib/csv.ts` writes each line: a field with a comma, a quote or a line break goes in double quotes (quotes doubled), and a name starting with `=`, `+`, `-`, `@` or a tab gets an apostrophe in front, so a spreadsheet opening the file never runs it as a formula ("CSV injection"; dish names are typed by people, and on the public demo by anyone).

## Recipe learning

`POST /api/recipes/learn` (owner only) sends the daily usage view and daily sales to the ML service, keeps learned values that pass the 5% noise cutoff, and saves them in one transaction. Details and results are in [ml.md](ml.md#used-by-the-web-app).

## Reports

The money pages: cost and margin per dish, the waste report and the owner's dashboard. The pages are in [frontend.md](frontend.md#reports-and-dashboard).

**No API routes.** These pages only read, and they read through the query functions on the server, so a route would be code with no caller. The pages check `viewReports` themselves (owner only), and the queries have their own tests.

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

On the committed demo data (all 55 usable days): waste ฿7,215.81 (minced beef ฿5,150.81, parmesan ฿1,190, mascarpone ฿875) and net over-use +฿32,780.99, mostly ribeye beef +6.8%, pancetta +20.1% and minced beef +14.4%. Every other ingredient is between −0.4% and +0.6%.

**Sales** (`sales.ts`), all as sales revenue = quantity × the price on the day of the sale:

| Function | What it gives | SQL |
|---|---|---|
| `salesSummary()` | The last 7 days against the 7 days before, with the change in % | `generate_series` for the two periods, `lag()` to compare them |
| `dailySales()` | Sales per day, 0 for days without sales | `generate_series` of days, `LEFT JOIN` |
| `weeklyDishSales()` | Sales per dish per week, Monday to Sunday: this week (so far) and the 4 before, with a total per week | `date_trunc('week')`, `sum() OVER (PARTITION BY week)`, sorted by the last full week |

Every dish on the menu is listed, even with no sales; a dish taken off the menu only if it sold in those weeks.

Each rule above was checked by breaking it on purpose and watching a test fail. Where a rule has two guards (other businesses' rows, corrections), both guards were removed together.

## Sales summaries

Our SQL computes every number; Claude only writes the words. The card that shows them is in [frontend.md](frontend.md#sales-summary-card).

**Periods** (`summaryPeriods()` in `lib/queries/summaries.ts`): the newest day with sales; the last 4 **finished** Monday-to-Sunday weeks; the last 3 **finished** calendar months; each with at least one day of sales. A period still running is never offered, because its summary would be out of date the next evening. The route checks the requested period against this list itself.

**Numbers** (`summaryNumbers()`, one statement in named steps):

| Number | Rule |
|---|---|
| Sales, servings | Sales = servings × the price on the day of the sale |
| Compared with | A day with the same weekday one week earlier; a week with the week before; a month with the month before. Compared **per day**, so a 31-day month is fair against a 30-day one |
| No comparison | Unless **both** periods have sales on every day: a missing upload must never look like a drop |
| Average per day | Sales ÷ the days that had sales |
| Best 3, slowest 3 | By sales; by servings among active dishes (0 included), never a best seller |
| Biggest drops | Up to 3 dishes down at least 10%, from at least 5 servings before (10 for a week, 20 for a month) |

**Writing a summary** (`lib/sales-summary.ts`):

1. Claude's summary of the period already exists: returned, no new call.
2. The numbers become facts: text such as `"฿72,200"` and `"-37.9%"` (`summaryFacts()`).
3. Who writes: no key → template (`no_api_key`); 30 Claude calls today already → template (`daily_limit`); Claude fails → template (`api_error`); a number in Claude's text that is not in the facts → template (`number_check`). Otherwise Claude's text.
4. Saved, unless the sales changed meanwhile.

**The Claude call** (`lib/llm.ts`): `POST https://api.anthropic.com/v1/messages` with plain `fetch`, model `claude-haiku-5-5`, at most 400 output tokens, a 20-second timeout and no retries. The key is `ANTHROPIC_API_KEY` in `web/.env.local`, read on the server only and never logged (only the status code is). Anything other than a finished answer (`stop_reason` `end_turn`), such as an error status or a cut-off text, counts as a failure. Thinking is turned off (`thinking: { type: "disabled" }`): Claude Haiku 5.5 would otherwise think first, and the thinking counts toward the 400 tokens (see [operations.md](operations.md)).

**The number check** (`checkNumbers()`): every number in Claude's text must appear in the facts sent. `฿72,200.00` and `฿72,200` count as the same number. Small plain counts ("the top 3") are allowed, but never as money or a percentage, so "fell 38%" for a fact of 37.9% is refused.

**The daily limit** (`bookClaudeCall()`): one atomic upsert, so two requests at once can never both take the last call ([the query](db.md#4-the-daily-claude-limit-one-atomic-upsert)). Calls are booked before asking Claude, so failed calls count too. About $0.0003 per summary.

**Saving** (`saveSummary()`): in one transaction, take an advisory lock for this business (`pg_advisory_xact_lock(7272, business_id)`), work the numbers out again and save only if they are the same as the ones the text was written from, then `INSERT … ON CONFLICT DO UPDATE … WHERE source = 'template'`: a template may be replaced, Claude's text never.

**Clearing** (`clearSummaries()`): an import, a replace or a delete takes the same lock and deletes, in its own transaction, every summary whose own period or compared period holds a changed day. A day summary uses its day and the same weekday a week earlier, not the days in between.

**The day summary after an upload**: `POST /api/uploads` and `PUT /api/uploads/[id]` write the newest day's summary when the file covers that day (a backfill of older days costs no call). It runs after the sales are committed; a failure is logged and never fails the upload. The upload's answer is unchanged, so staff still see no money.

`POST /api/summaries` with `{ kind, start }` (owner): 201 written, 200 Claude's text existed already, 404 not a period this business may summarise, 409 the sales changed while writing.

## Change history

Rows in `audit_log`, each written **in the same transaction** as its change (`writeAudit()` in `lib/queries/audit.ts`), one per field that really changed:

| Change | Fields | By |
|---|---|---|
| Ingredient | name, cost per unit, minimum, maximum, on/off | owner or staff |
| Dish | name, price, on/off | owner |
| Sales upload | replaced (old file → new file), deleted | owner |

- Both values come from the database (the row before, and the row `RETURNING` after the change), so comparing the text is enough: a cost typed as `0.42` or `0.4200` is stored as `0.4200` either way and is not logged twice.
- An upload is described in words (`fixed.csv: 2026-03-10 to 2026-03-11, 5 servings`), because after a delete its row is gone; that is why `entity_id` has no foreign key.
- Not logged: counts, deliveries and discards (their own tables keep who and when), recipes, opening hours.

`listChanges()` reads 50 rows at a time, newest first, with **keyset paging**: `WHERE (a.at, a.id) < (the last row's at, its id)`. The database jumps straight there with the index `audit_log (business_id, at)`; `OFFSET` would read and throw away every earlier row. `id` breaks ties between rows written in one transaction. A cursor id from another business finds no row, so its page is empty.

## Forecast

Pages read it through `stockForecast()` in `lib/forecast.ts`; there is no new route or table.

1. **History** (`latestSalesRun()`): the latest **unbroken** run of days with sales of active dishes, at most 56 days. The ML service refuses missing days, and filling one with 0 would pretend nothing was sold. Found with gaps and islands ([the query](db.md#3-forecast-history-gaps-and-islands)).
2. **Recipes** (`forecastRecipes()`): the real amount per serving, learned where found, else typed in. Active dishes and ingredients only.
3. **The ML service** (`forecastUse()` in `lib/ml.ts`, 5-second timeout): the use of each ingredient on each of the next 14 days, from the day after the last uploaded sales day.
4. **Days of stock left** (`daysOfStock()`): add up the use day by day and count the whole days the current stock covers. In whole thousandths, never JavaScript decimals (`2.007 * 1000` is `2007.0000000000002` in JavaScript). No use at all means no forecast.
5. **Red** under 3 days (`willRunOut()` in `lib/levels.ts`).

`stockForecast()` never throws: fewer than 14 days in a row, no recipes, no sales, or the service off or refusing the data each give a state the pages explain in words.

Known limits: stock about to expire still counts as usable; no deliveries are assumed; before recipe learning has run, typed-in amounts are used; the forecast starts after the last uploaded sales day, while the stock is today's.

## Calling the private ML service

On Cloud Run the ML service is private: Google lets a call through only if it carries a Google ID token for the web app's own account (the `mise-web` service account, the only one allowed to call it). `mlAuthHeaders()` in `lib/ml-auth.ts` adds that token to both calls:

1. Only on Cloud Run, which sets `K_SERVICE` in every service it runs. Locally and in Docker Compose nothing is added and the ML service is open.
2. The token comes from Google's metadata server, which only code running inside Cloud Run can reach. No key file exists anywhere.
3. The token names the service it is for (its "audience"): the ML service's address from `ML_SERVICE_URL`, without a path.
4. A token lasts one hour. It is kept and reused until under 5 minutes are left, so a page does not wait for the metadata server on every forecast.
5. No token (the metadata server fails) counts as "service not reachable": recipe learning answers 503, the forecast says "Forecast unavailable". The token is never written to the log.

**Waking it early.** After a quiet period Cloud Run stops the ML service, and the first call then waits about 14 seconds while it starts: longer than the forecast's 5 seconds. So the login page calls `POST /api/ml/wake` when it opens. The route calls the service's `/health` (with the token, through `wakeMl()` in `lib/ml.ts`) and always answers `204` with no body, so it tells the caller nothing about the service. It waits for the answer (at most 20 seconds) before replying, because Cloud Run gives an instance CPU only while a request is open: work left running after the reply could stall before the call goes out. It is a POST, so robots that follow links never wake the service. Failures only go to the server log.

The Google side (the `mise-web` and `mise-ml` service accounts, the Cloud Run Invoker permission, the private service) is in [deployment.md](deployment.md#accounts-and-permissions).

## Tests

From the project folder. `npm test` runs all 488 tests (backend and frontend together). The 4 contract tests in `tests/ml-contract.test.ts` call the real ML service instead of a stand-in, so they only run when `ML_CONTRACT_URL` is set (the `contract` job in CI does that).

```
cd web
npm test
npm run typecheck
npm run lint
```

- Vitest against the real database in `.env.local` (migrations and demo seed needed). Each test file builds two small test businesses, A and B, and removes them afterwards. Business B exists to prove that A can never see or change its rows.
- Auth.js, the ML service and the Claude API are replaced by stand-ins, so tests can log in as any user and never call a real service. `vitest.config.mts` removes `ANTHROPIC_API_KEY` after loading `.env.local`, so a real key there is never used by a test.
- `tests/forbidden-actions.test.ts` finds every API route on disk and checks each one as logged out, disabled, staff and owner against a list of rules. A new route without a rule fails the test by name.
- Each step's tests were checked by breaking the code on purpose and watching them fail.
