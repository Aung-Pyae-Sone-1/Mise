# Frontend (web pages)

The pages of the Next.js app in `web/`. Built in Phase 4, on the API from [backend.md](backend.md). Setup is in the [README](../README.md#4-web-app).

Desktop first. Layouts use flex, grid and percentages with no fixed page widths, so phone layouts need small changes later, not a rewrite.

## Stack

| Part | Choice |
|---|---|
| Framework | Next.js 16 App Router, with `cacheComponents` |
| Components | shadcn/ui (base-nova style, on Base UI): button, card, input, label, badge, alert |
| Styles | Tailwind CSS v4, Mise colours as theme roles in `app/globals.css` |
| Font | IBM Plex Sans |

## Pages

| Page | Address | Who | What it shows |
|---|---|---|---|
| About | `/about` | Everyone, no login | The problem, how it works in 3 steps, what it found in the demo bistro, tech stack, "Try the demo" |
| Login | `/login` | Everyone | Username and password, the demo accounts. One message for every failure |
| Logged out | `/logged-out` | Everyone | "You have been logged out", with a link to log in |
| Home | `/` | Owner, staff | Greeting and business day, the closing card during the window, "Needs attention" alerts, big buttons to each part |
| Menu | `/menu` | Both (edit: owner) | Dishes with price, ingredient count and a recipe check; dishes taken off the menu; add a dish |
| Dish | `/menu/[id]` | Both (edit: owner) | Recipe table (recipe, learned, difference), banner for lines more than 10% over the recipe, edit/add/remove lines, dish details, "Run recipe learning" |
| Inventory | `/inventory` | Both | 7-day expiry list, search, "low stock" and "expiring soon" filters, the ingredient table, add an ingredient |
| Ingredient | `/inventory/[id]` | Both | Batches, add a delivery, record a discard or loss, edit details, history of counts and adjustments |
| Daily closing | `/closing` | Both | Tab 1: upload sales (preview, problems, name matching, overlap warning, import) |
| Count stock | `/closing/count` | Both | Tab 2: every ingredient with an input; corrections or a refusal shown per row |
| Past uploads | `/closing/uploads` | Both (replace and delete: owner) | Earlier uploads; sales in baht for the owner only |
| Settings | `/settings` | Both (hours: owner) | Appearance (light, dark, same as this device) and opening hours |

The three closing pages share one header: the business day, the closing window, a two-job checklist (the same as the home card) and the tabs.

On every logged-in page:
- **Top bar:** Mise (home), Menu, Inventory, Closing, Settings, About; the g/kg switch; the user's name, role and Log out.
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

**Stock count.**
- The recorded stock is **not** shown before counting, because a count that starts from the expected number tends to copy it.
- Each filled box is saved with its own request, so one refused count never undoes the others.
- Each row then says what happened: it matched, it was corrected (by how much), or it was refused as too far above the records, with a link to add the missing delivery.

**Past uploads.** The owner can replace a file (same screen as the upload; the upload keeps its id) or delete it after a confirmation.

## Closing reminder

`components/closing-reminder.tsx`, in the `(app)` layout, asks `GET /api/closing-status` when a page opens, once a minute, and when the tab comes back into view. It doesn't ask while the tab is hidden.

- **Popup** (the browser's `<dialog>`): when the closing window is open and the jobs are not done. It comes once per business day; Later, Esc and Go to closing all count as seen. "Seen" is kept in local storage.
- **Banner:** from the window opening until both jobs are done, also after the window ends, until the business day ends. Its button goes to the first unfinished job.
- **Where it stays quiet:**
  - On the closing pages, because their checklist says the same.
  - No banner on home, because the closing card says the same.
- Shown to owner and staff. It never blocks anything.
- The rules are a plain function, `reminderView()` in `lib/closing-reminder.ts`, tested on its own.

## Light and dark

- **Settings → Appearance:** Same as this device (default), Light or Dark. Saved per browser in the cookie `mise_theme`.
- **No white flash.** A small script in `<head>` (`THEME_SCRIPT` in `lib/theme.ts`) reads the cookie and sets `class="dark"` on `<html>` before the page is painted. "Same as this device" keeps following the device when it switches.
  - The server doesn't read this cookie, so About, Login and Logged out stay static.
- **Colours are roles, never raw colours.** Components use roles such as `bg-card`, `text-muted-foreground`, `bg-warning-soft` or `bg-bar`. Each role has a light and a dark value in `app/globals.css`, so a component never needs to know which mode is on.
- Every text colour keeps at least 6:1 contrast with its background in both modes (WCAG AA asks for 4.5:1). This was checked by calculation.

## Tests

```
cd web
npm test              # 314 tests (backend and frontend together)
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
| `expiring-route.test.ts`, `recipe-drift-route.test.ts` | The two Phase 4 routes |
| `recipe-page.test.ts` | Recipe difference and the 10% mark, recipe line counts |
| `closing-page.test.ts` | Today's counts: newest per ingredient, only today, only this business |
| `closing-reminder.test.ts` | When the popup and banner show, and where they stay quiet |
| `theme.test.ts` | The head script, run in a pretend browser |

Each new test was checked by breaking the code on purpose and watching it fail.

Pages themselves are checked by hand, in a browser, as owner and as staff, in light and dark mode: every form, every refusal (for example a staff delete answered 403), and the closing reminder appearing by itself when the window opens.

## Known limits

- **Desktop first.** Phone layouts come later, starting with the count screen.
- **Logged-out visitors in production.** A logged-out visitor to an app page first gets an empty page shell, which then sends them to the login page. A `proxy.ts` (formerly middleware) could answer with a real redirect; it is left for the deployment phase.
- **Production login setting.** `next start` needs `AUTH_TRUST_HOST=true`, otherwise Auth.js refuses every login.
- **Reminder needs an open app.** The reminder only works while the app is open in a browser; there are no push notifications.
- **Per-browser settings.** The g/kg and light/dark choices are per browser, not per account.
- **Time boxes.** The Settings time boxes show 12- or 24-hour time depending on the browser; the saved value is always 24-hour.
