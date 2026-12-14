# Frontend (web pages)

The pages of the Next.js app in `web/`. Built in Phase 4 and extended in Phase 5 (the money pages) and Phase 6 (sales summaries, change history, forecast), on the API from [backend.md](backend.md). Setup is in the [README](../README.md#4-web-app).

Desktop first. Layouts use flex, grid and percentages with no fixed page widths, so phone layouts need small changes later, not a rewrite.

## Stack

| Part | Choice |
|---|---|
| Framework | Next.js 16 App Router, with `cacheComponents` |
| Components | shadcn/ui (base-nova style, on Base UI): button, card, input, label, badge, alert |
| Styles | Tailwind CSS v4, Mise colours as theme roles in `app/globals.css` |
| Font | IBM Plex Sans |
| Charts | Recharts 3 (`recharts` and `react-is`, pinned; `react-is` must match the React version) |

## Pages

| Page | Address | Who | What it shows |
|---|---|---|---|
| About | `/about` | Everyone, no login | The problem, how it works in 3 steps, what it found in the demo bistro, tech stack, "Try the demo" |
| Login | `/login` | Everyone | Username and password, the demo accounts. One message for every failure. Opening it wakes the ML service in the background (`app/(public)/login/_components/wake-ml.tsx`, Phase 8) |
| Logged out | `/logged-out` | Everyone | "You have been logged out", with a link to log in |
| Home | `/` | Owner, staff | Greeting and business day, the closing card during the window, "Needs attention" alerts (with "out of stock or running out" from Phase 6). Owner only: the Sales summary card and the dashboard (below) |
| Menu | `/menu` | Both (edit: owner) | Dishes with price, ingredient count and a recipe check; dishes taken off the menu; add a dish. Owner only: a margin column |
| Dish | `/menu/[id]` | Both (edit: owner) | Recipe table (recipe, learned, difference), banner for lines more than 10% over the recipe, edit/add/remove lines, dish details, "Run recipe learning". Owner only: the cost and margin card |
| Inventory | `/inventory` | Both | 7-day expiry list, search, "low stock" and "expiring soon" filters, the ingredient table with how long each stock lasts, add an ingredient |
| Ingredient | `/inventory/[id]` | Both | How long the stock lasts and the forecast use for 7 days, batches, add a delivery, record a discard or loss, edit details, history of counts and adjustments |
| Daily closing | `/closing` | Both | Tab 1: upload sales (preview, problems, name matching, overlap warning, import), and a sample file for today |
| Count stock | `/closing/count` | Both | Tab 2: every ingredient with an input; corrections or a refusal shown per row |
| Past uploads | `/closing/uploads` | Both (replace and delete: owner) | Earlier uploads; sales in baht for the owner only |
| Settings | `/settings` | Both (hours: owner) | Opening hours first, then Appearance: light or dark, 4 colour themes, text size and font |
| Waste report | `/reports` | Owner | Waste (thrown away and lost) and over-use, last 7 or 28 days |
| Change history | `/reports/history` | Owner | Who changed what: ingredient details, dish names and prices, replaced or deleted uploads |

The three closing pages share one header: the business day, the closing window, a two-job checklist (the same as the home card) and the tabs.

On every logged-in page:
- **Top bar:** the Mise logo and name (home), Menu, Inventory, Closing, Reports (owner only), Settings, About; the g/kg switch; the user's name, role and Log out.
- **Closing reminder:** see below.

## How a page works

**Reading data.** Pages are server components. They call the query functions in `lib/queries/` directly, with the business id of the logged-in user, so no data is fetched by the browser.

**Changing data.** Forms are small client components (in each page's `_components/` folder). They send JSON to the API routes with `sendJson()` from `lib/api-client.ts`, show the field errors the server returns, and call `router.refresh()` so the page reads the new data. The server checks everything again: a form's own checks only give a clearer message sooner.

**The login check.** `requirePageUser(action)` in `lib/auth/page-guard.ts` is the page version of `requireUser()`:

| Visitor | Goes to |
|---|---|
| Never logged in (no login cookie) | `/login` |
| Login cookie that no longer works (account switched off, cookie invalid) | `/logged-out` |
| Logged in, but the role may not open this page | `/` |

- The `(app)` layout and each page both call it. React's `cache()` makes it ask the database once per page load.
- `await connection()` tells Next.js to run it only for a real request, never while building pages ahead of time.
- Pages under `(app)` set `export const instant = false`: they are made fresh for every request.
- **`proxy.ts` comes first** (Phase 7). It runs before any page is made: a request for an app page with no Auth.js login cookie at all gets a real `307` to `/login`. Without it, the page would stream its static part first and could only send the browser an empty page that then redirects itself. It only checks that a login cookie is *there* (no database, no decrypting); `requirePageUser()` above stays the real check. The proxy leaves `/api/...` (routes answer 401 as JSON), `/_next/...`, `/login`, `/logged-out`, `/about` and files alone. A login cookie that is there but no longer works still reaches the page, which sends the visitor to `/logged-out`.
- **Hiding a button is never the security.** Staff don't see owner buttons, but the API refuses them anyway (403), and the tests check that.

**Static pages.** About, Login and Logged out do not depend on the visitor, so Next.js builds them once (`○` in the build output).

## Amounts, money and time

- **g/kg switch.** One switch in the top bar, remembered per browser in the cookie `mise_units`. It changes only how amounts are shown and typed; the database always keeps g, ml and pcs.
  - `lib/units.ts` converts with whole numbers of thousandths (`BigInt`), never JavaScript decimals, so 999.96 g is shown as 0.999 kg (cut off, not rounded) and nothing drifts.
  - Inputs follow the switch: in kg mode, 0.79 is saved as 790 g.
- **Money.** `formatBaht()` works on the exact text from the database: `1090.00` → `฿1,090`, `189.50` → `฿189.50`.
- **Time.** All dates and times are shown on the Bangkok clock and calendar (`lib/format.ts`).
- **Names.** Ingredient names are stored in lower case (migration `016`) and shown with a capital first letter.
- **Levels.** `lib/levels.ts` holds the colour rules once, so the home page and inventory cannot disagree: expiring in 0–2 days red, 3–5 orange; below the minimum is "low". A dish line is marked when its learned quantity is more than 10% above the recipe (the same rule the `/api/recipe-drift` route uses).

## Daily closing

**Sales upload.** Two calls, both with the whole file:
1. **Preview:** the server checks every row and saves nothing. The page shows rows and days, problems with row numbers, names the menu doesn't know (each with a list of dishes, suggestions first), and a warning when those days were already uploaded.
2. **Import:** enabled only when there are no problems and every name has a dish. The server checks everything again and saves all rows or none.

Under the drop area: "No file at hand? **Download a sample file for today**, made from the sales of the same weekday last week" (Phase 7). A plain link to `GET /api/uploads/sample` ([backend.md](backend.md#sales-csv-upload)); the browser sends the login cookie and saves the file. It sits outside the drop area's `<label>`, so clicking it never opens the file chooser, and it is not shown when the owner replaces an old upload.

**Stock count.**
- The recorded stock is **not** shown before counting, because a count that starts from the expected number tends to copy it.
- Each filled box is saved with its own request, so one refused count never undoes the others.
- Each row then says what happened: it matched, it was corrected (by how much), or it was refused as too far above the records, with a link to add the missing delivery.

**Past uploads.** The owner can replace a file (same screen as the upload; the upload keeps its id) or delete it after a confirmation.

## Reports and dashboard

Added in Phase 5. All of it is **owner only**: each page or part checks `can(role, "viewReports")` before it reads anything, so staff never receive these numbers, not even hidden. `/reports` sends staff to the home page. The queries and their rules are in [backend.md](backend.md#reports).

**Periods.** A "Last 7 days / Last 28 days" switch (`components/period-switch.tsx`) made of plain links (`?days=28`), so the server builds the page and no JavaScript is needed. Every period ends on the last day with uploaded sales, and the page says which day.

**Dish page: Cost and margin.** One serving: price, recipe cost, real cost, margin. The chosen period: servings sold, sales, over-use in words ("฿680.63 more than the recipe"), and the ingredients used (estimated). If an ingredient has no cost per unit, the card names it instead of showing a cost that is too low.

**Menu list.** A margin column, for example "฿345.27 (82.2%)", or "No recipe" or "Cost unknown".

**Waste report (`/reports`).** Two sections with their own totals, never added together:
- **Waste**: a chart and a table per ingredient (thrown away, lost, baht), biggest first.
- **Over-use**: expected, actual, difference, %, baht and days counted per ingredient, with plus signs kept, and a net total. "Days counted 6 of 7" shows when a count is missing.

**Home: the owner's dashboard.** Under the existing home content:
- tiles for sales of the last 7 days (with the change against the 7 days before), waste and net over-use; the last two open the waste report;
- a chart of sales per day for the last 28 days;
- sales per dish per week: Monday to Sunday, this week marked "so far, N days", the 4 weeks before it, a total row (in the table footer, tinted with the theme colour so it stands out), sorted by the last full week (Phase 7): the newest week while it is complete, otherwise the week before, because on a Monday the newest week holds only one day. Dishes taken off the menu are marked.

**Charts.** Two Recharts charts, the only parts of these pages that run in the browser (for the hover details):

| Chart | Colours |
|---|---|
| Waste per ingredient (`reports/_components/waste-chart.tsx`) | Stacked bars: `--chart-1` blue (thrown away), `--chart-2` orange (lost), a legend and hover box in the table's order |
| Sales per day (`_components/sales-chart.tsx`) | One series, `--chart-3` green, no legend (the heading names it) |

- The colours were checked with a palette check (lightness, colour-blind separation, contrast on the card colour) in light and dark mode; each mode has its own step.
- The orange is under 3:1 on white, so every chart has a table with the exact numbers.
- Text in the legend and hover box uses the text colours; only the small marks are coloured.

## Sales summary card

Added in Phase 6, at the top of the owner's dashboard (`_components/summary-card.tsx`). The rules behind it are in [backend.md](backend.md#sales-summaries).

- **Day / Week / Month** tabs, and for weeks and months the finished periods as pills ("30 Nov to 6 Dec", "November 2026"). All are plain links (`/?summary=week&start=2026-11-30`) with `scroll={false}`, so the page does not jump. `pickSummary()` in `lib/summary-choice.ts` only ever picks a period the server offers; anything else in the address falls back to the newest.
- The summary is shown as plain text (React escapes it), with who wrote it: "Written by Claude from the sales numbers…" or "Written from a template… because Claude could not be reached".
- **Generate summary** (no summary yet) and **Try Claude again** (a template) are the only parts that run in the browser (`generate-summary.tsx`). They send `{ kind, start }` and refresh the page. Without a key, the card says to add `ANTHROPIC_API_KEY` and restart instead of offering a button that cannot work. Whether a key is set is checked **now**, so a summary written before the key was added can still be retried.
- Staff never get the card: it is part of the owner's dashboard, and the API answers them 403.

## Change history page

`/reports/history` (feature 11), a second tab next to Waste (`reports/_components/report-tabs.tsx`). Owner only (`viewReports`); staff are sent to the home page.

- When, who (name and role), what ("Ingredient: Pancetta"), and the change ("Cost per g: ฿0.55 → ฿0.42"), newest first, 50 per page with "Older changes" and "Newest changes" links (`?before=<id>`).
- `describeChange()` in `lib/change-text.ts` writes each row the way the other pages do: costs like the ingredient page, minimum and maximum in g or kg following the switch, prices in baht. A field it does not know is shown as stored, never hidden.

## Forecast on the pages

Phase 6 (feature 12). The pages call `stockForecast()` on the server ([backend.md](backend.md#forecast)); it never throws.

| Page | Shows |
|---|---|
| Inventory | A **Lasts** column ("about 4 days", "under 1 day", "out of stock", "14+ days", "no forecast"). Under 3 days the Status badge is red **Will run out**, which wins over orange "Low". Under the title: "Forecast from sales up to 12 Dec, with the stock on record now." |
| Ingredient | A **Lasts** figure (red, with "Will run out" written out) and "Forecast use in the next 7 days" |
| Home | A red alert for everyone: "out of stock or running out", each ingredient with how long it lasts. An ingredient listed there is not repeated under "Below minimum" |

Without the ML service, every page still loads and says "Forecast unavailable"; Inventory falls back to the "Low" badges and home says that "will run out" cannot be checked, rather than staying silent.

## Closing reminder

`components/closing-reminder.tsx`, in the `(app)` layout, asks `GET /api/closing-status` when a page opens, once a minute, and when the tab comes back into view. It doesn't ask while the tab is hidden.

- **Popup** (the browser's `<dialog>`): when the closing window is open and the jobs are not done. It comes once per business day; Later, Esc and Go to closing all count as seen. "Seen" is kept in local storage.
- **Banner:** from the window opening until both jobs are done, also after the window ends, until the business day ends. Its button goes to the first unfinished job.
- **Where it stays quiet:**
  - On the closing pages, because their checklist says the same.
  - No banner on home, because the closing card says the same.
- Shown to owner and staff. It never blocks anything.
- The rules are a plain function, `reminderView()` in `lib/closing-reminder.ts`, tested on its own.

## Appearance

**Settings → Appearance**, for everyone, saved per browser in cookies (like g/kg). Each choice applies at once, and "Back to the Mise look" resets all four.

| Choice | Options | Cookie |
|---|---|---|
| Light or dark | Same as this device (default), Light, Dark | `mise_theme` |
| Colour theme | Basil (default), Espresso, Indigo, Neon | `mise_palette` |
| Text size | A slider with five stops: Standard (default, 100%), A little larger (106.25%), Large (112.5%), Larger (118.75%), Extra large (125%) | `mise_text` |
| Font | IBM Plex Sans (default), Nunito, Elegant (Playfair Display headings, Plex for the rest), Atkinson Hyperlegible Next | `mise_font` |

- **The themes suit different places:** Basil for any restaurant, Espresso for cafés (a latte: khaki white and milky coffee brown, with a thin line of milk foam under the top bar), Indigo for seafood and sushi, Neon (red and black, a red glow under the top bar) for bars.
- **The font choices are a small row of four buttons**, each name written in its own font (the full name and a short description show on hover).
- **Text size is a slider** under the fonts, drawn like the one in iPhone settings: a small A, a thin grey track with a tick at each of the five stops, a white round thumb with a soft shadow, a big A, no box around it, and the name of the current stop above it. It is the browser's own range input (styled by `.size-slider` in `globals.css`), so arrow keys, touch and screen readers work as usual.
- **No flash.** A small script in `<head>` (`THEME_SCRIPT` in `lib/theme.ts`) reads the cookies and sets `class="dark"`, `data-palette`, `data-text` and `data-font` on `<html>` before the page is painted. It only accepts values from the lists in `lib/theme.ts`, so a broken cookie means "default". "Same as this device" keeps following the device when it switches.
  - The server reads these cookies only on Settings (to mark the current choices), so About, Login and Logged out stay static.
- **Colours are roles, never raw colours.** Components use roles such as `bg-card`, `text-muted-foreground`, `bg-warning-soft` or `bg-bar`. Each theme in `app/globals.css` is a block of those roles, with a light and a dark version, so a component never needs to know which theme is on. A Settings preview swatch carries `data-palette` itself, so it shows its theme on its own.
- **A theme never changes a meaning.** The urgent red, the warning amber and the waste chart's two colours are set once for all themes. Only the look changes: background, cards, buttons and links, the top bar, the sales bars.
- **Text size** changes the base size of the page. Tailwind sizes almost everything in rem, so text, spacing, buttons and chart labels grow together.
- **Fonts** are loaded with `next/font`, Latin letters only. Plex is preloaded; the others download only when chosen. Headings use their own variable, so "Elegant" changes only the headings. Atkinson Hyperlegible Next has digits of different widths unless asked, so it switches on same-width digits for the whole page; the other three have them already.
- **Checked by a test** (`tests/appearance.test.ts`), which reads the real stylesheet:
  - every theme on the list has its light and dark blocks, and back;
  - no theme redefines a colour with a meaning;
  - every text colour reaches 4.5:1 against its background, in every theme and mode (the lowest is about 5.5:1).

## Logo

Four tiles in a neat grid, one of them a basil leaf: "everything in its place", the meaning of *mise en place*. Chosen from five options on 13 Dec 2026.

| Where | File | Colours |
|---|---|---|
| Top bar, login and About pages | `components/logo.tsx` (inline SVG) | From the page: the tiles take the text colour, the leaf a mix of that and the theme colour, so the logo follows every colour theme in light and dark (`.logo-on-bar`, `.logo-on-page` in `globals.css`) |
| Browser tab | `app/icon.svg` | Fixed: white tiles and a light green leaf on a Basil green square |
| Phone home screen | `app/apple-icon.png` (180 × 180) | The same, full square (the phone rounds the corners) |
| Link preview | `app/opengraph-image.png` (1200 × 630) and `opengraph-image.alt.txt` | The icon, the name and one line about the app, on the dark top-bar colour |

- Next.js finds these files by name and adds the right `<link>` and `<meta>` tags itself.
- The link preview needs the site's full address: set `SITE_URL` when deploying (`metadataBase` in `app/layout.tsx`). Without it, the address falls back to `http://localhost:3000`.
- `proxy.ts` lets every path with a dot through, so these files load for logged-out visitors and link-preview robots too.

## Tests

From the project folder. `npm test` runs all 481 tests (backend and frontend together).

```
cd web
npm test
npm run typecheck
npm run lint
```

Phase 4 added tests for the logic behind the pages:

| File | What it checks |
|---|---|
| `units.test.ts` | g/kg conversion, cutting off at 3 decimals, typed amounts |
| `format.test.ts` | Dates, Bangkok times, "expires in" wording, baht |
| `levels.test.ts` | Expiry colours and "below minimum" |
| `page-guard.test.ts` | Who goes to `/login`, `/logged-out` or `/` |
| `proxy.test.ts` (Phase 7) | Where the proxy runs (every app page, not the public pages, the API or files) and what it does (no login cookie: a 307 to `/login`; a login cookie: through to the page) |
| `expiring-route.test.ts`, `recipe-drift-route.test.ts` | The two Phase 4 routes |
| `recipe-page.test.ts` | Recipe difference and the 10% mark, recipe line counts |
| `closing-page.test.ts` | Today's counts: newest per ingredient, only today, only this business |
| `closing-reminder.test.ts` | When the popup and banner show, and where they stay quiet |
| `theme.test.ts` | The head script, run in a pretend browser: mode, theme, text size and font |
| `appearance.test.ts` | Every colour theme in the real stylesheet (complete, no meaning changed, readable) and every text size step |

Phase 5 added:

| File | What it checks |
|---|---|
| `menu-cost.test.ts` | The cost view (recipe and real cost, missing costs, no recipe, price 0), the report period, one dish in a period |
| `waste-report.test.ts` | Waste and over-use on a hand-made history: only counted days, no corrections, no cost, totals, other businesses |
| `sales-dashboard.test.ts` | Last 7 days vs the 7 before, sales per day with 0 days, Monday weeks, which dishes are listed and their order (by the last full week from Phase 7) |
| `upload-sample.test.ts` (Phase 7) | Today's sample file: copied from the same weekday a week earlier (or the newest earlier day), dishes on the menu only, quoted names, passes the upload checks, staff allowed, 404 without sales; CSV writing and formula protection |
| `format.test.ts`, `page-guard.test.ts` | Plus signs on differences; staff kept out of `viewReports` pages |

Phase 6 added:

| File | What it checks |
|---|---|
| `summaries.test.ts`, `summary-text.test.ts` | Summary periods and numbers on hand-made histories, clearing when sales change, the facts, the template and the number check |
| `sales-summary.test.ts` | Writing a summary with a stand-in Claude: answers, failures, the number check, the daily limit (also 8 requests at once), the lock, the route, the day summary after an upload |
| `summary-choice.test.ts` | The card's choice from the address bar, and when to offer "Try Claude again" |
| `audit.test.ts`, `change-text.test.ts` | Which changes write history rows (in the same transaction), keyset paging, other businesses, and the words |
| `forecast.test.ts` | The latest unbroken run, the real recipe amounts, days of stock left (also the JavaScript decimal trap), the red level, and the service answering, refusing or off |

Each new test was checked by breaking the code on purpose and watching it fail.

Pages themselves are checked by hand, in a browser, as owner and as staff, in light and dark mode: every form, every refusal (for example a staff delete answered 403), and the closing reminder appearing by itself when the window opens.

## Known limits

- **Desktop first.** Phone layouts come later, starting with the count screen.
- **A login cookie that no longer works.** `proxy.ts` gives a visitor with no login cookie a real redirect. A visitor whose cookie is there but no longer works (account switched off, cookie expired) still gets the page's own redirect to `/logged-out`, which in production arrives as an empty page that sends itself on.
- **Production login setting.** `next start` needs `AUTH_TRUST_HOST=true`, otherwise Auth.js refuses every login.
- **Reminder needs an open app.** The reminder only works while the app is open in a browser; there are no push notifications.
- **Per-browser settings.** The g/kg and light/dark choices are per browser, not per account.
- **Time boxes.** The Settings time boxes show 12- or 24-hour time depending on the browser; the saved value is always 24-hour.
- **Today's costs for past waste.** Waste and over-use are valued at the ingredient's current cost per unit, not the price paid for that delivery.
- **Forecast and expiry.** Stock about to expire still counts as usable, so an ingredient can show "14+ days" and "expires tomorrow" in the same row; the expiry badge says so.
- **A key needs a restart.** The app reads `ANTHROPIC_API_KEY` when it starts.
