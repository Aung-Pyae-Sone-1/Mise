<p><img src="web/app/icon.svg" width="72" height="72" alt="Mise logo: four tiles, one of them a basil leaf"></p>

# Mise

[![CI/CD](https://github.com/Aung-Pyae-Sone-1/Mise/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Aung-Pyae-Sone-1/Mise/actions/workflows/ci.yml)

The name comes from *mise en place*, the chef's term for "everything in its place".

- **What it is:** an inventory web app for restaurants that tracks ingredients with their expiry dates, imports the day's sales and learns what every dish really uses.
- **Machine learning:** a service learns how much of each ingredient every dish really uses, from the restaurant's own stock counts and sales.
- **What it shows:** cost, waste and expiry alerts, and a forecast of when stock will run out.
- **AI summaries:** Claude writes plain-language sales summaries; our SQL computes every number, Claude only writes the words.
- **Deployment:** the web app and the ML service each run in their own Docker image on Google Cloud Run.
- **CI/CD:** GitHub Actions tests every change, then builds the images, updates the database and puts each new version live only after it passes its checks.

**Live demo:** https://mise-web-435588767686.asia-southeast1.run.app (log in as `demo_owner` / `owner123` or `demo_staff` / `staff123`; synthetic data, rebuilt every night)

[What it does](#what-it-does) · [Screenshots](#screenshots) · [Stack](#stack) · [Set up locally](#set-up-locally) · [Tests](#tests) · [Limitations](#limitations) · [Docs](#more-detail)

## What it does

- Tracks ingredients as deliveries (batches), each with its own expiry date, plus a daily stock count.
- Imports daily sales from a CSV file, with a preview and name matching before anything is saved.
- Learns the real quantity of each ingredient per serving from stock and sales history, so it can spot dishes that use more than their recipe says.
- Shows the owner the cost and margin of each dish, a waste report (stock thrown away or lost, and use beyond the recipes), and sales per dish per week.
- Reminds staff to upload sales and count stock in a closing window after closing time, and lists batches that expire within 7 days.
- Writes a short sales summary for the owner with Claude: each new day by itself, finished weeks and months on request. Our SQL computes every number and a number check refuses any number Claude did not get; a template takes over when Claude is not used.
- Forecasts how many days each ingredient's stock lasts and warns when it will run out, and keeps a change history of who changed what.
- Two roles, owner and staff, checked on the server for every request.
- Web pages for all of it: home with alerts and the owner's dashboard, menu and recipes, inventory, daily closing, reports, settings with 4 colour themes (light and dark), text sizes and fonts, and a public About page.

All demo data is **synthetic**: an Italian bistro in Bangkok made by `data/generate.py`.

## Screenshots

### Owner's dashboard

A sales summary written by Claude from numbers computed in SQL, and the week's sales, waste and over-use.

![The owner's dashboard: a sales summary written by Claude from numbers computed in SQL, and the week's sales, waste and over-use](docs/images/dashboard.png)

---

### Learned recipe vs the typed-in one

Recipe learning found that Spaghetti Carbonara uses about 19% more pancetta than its recipe.

![Spaghetti Carbonara uses about 19% more pancetta than its recipe](docs/images/dish.png)

---

### Waste report

Stock thrown away or lost, and actual use against the recipes, in grams and baht.

![Waste report: stock thrown away or lost, and over-use against the recipes](docs/images/waste-report.png)

---

### Sales upload

Every row of the day's CSV is checked and previewed before anything is saved.

![Sales CSV preview: every row checked before anything is saved](docs/images/upload-preview.png)

## Stack

| Part | Choice |
|---|---|
| Web app and API | Next.js (App Router, route handlers), TypeScript |
| Pages | Tailwind CSS, shadcn/ui and Recharts |
| Database | PostgreSQL 16, hand-written SQL with the `pg` driver, no ORM |
| Login | Auth.js v5 (Credentials provider) and bcrypt |
| ML service | Python, FastAPI, pandas, scipy |
| AI summaries | Claude API (`claude-haiku-5-5`), called from the server with `fetch` |

```
Browser → Next.js (pages, API routes, login, role checks) → PostgreSQL
                    ├──→ FastAPI ML service (recipe learning, forecast)
                    └──→ Claude API (sales summary text only)
```

Only the Next.js app talks to the database. The ML service receives rows as JSON and never reads the database.

Live, both run as Docker images on Google Cloud Run in Singapore, the database is Neon Postgres, and the ML service is private (only the web app may call it); details in [docs/deployment.md](docs/deployment.md).

## Repository layout

| Folder | Contents |
|---|---|
| `web/` | Next.js app: pages, API routes, query functions, tests |
| `db/` | Migrations, migration runner, constraint tests, demo seed |
| `ml/` | Recipe learning notebook and the FastAPI service |
| `data/` | Synthetic data generator, sample sales CSV, answer key |
| `docs/` | Details for each part: [database](docs/db.md), [ML service](docs/ml.md), [backend](docs/backend.md), [frontend](docs/frontend.md), [deployment](docs/deployment.md), [operations](docs/operations.md), [security](docs/security.md) |
| `.github/workflows/` | CI/CD (`ci.yml`: the tests on every push and pull request, then automatic deploys from `main`) and the nightly reset of the live demo data |

## Set up locally

You need Docker, Node 22 or newer, Python 3 and `psql`. Run each block below from the project folder.

**`psql` needs `DATABASE_URL`.** The `psql` commands read the database address from `DATABASE_URL`, which lives in `.env` (and the same address in `web/.env.local`). A new terminal does not know it, and `psql` then asks for a password. In each new terminal, load it once from the project folder; the value is not printed:

```
export $(grep '^DATABASE_URL=' .env)
```

### 1. Database

After copying `.env.example`, set a real password in `.env` (the file is git-ignored). Postgres runs in the container "mise_db" on port 5433, and `npm run migrate` applies `db/migrations/*.sql` in order.

```
cp .env.example .env
docker compose up -d
cd db
npm install
npm run migrate
```

### 2. Demo data

Load it into a freshly migrated, empty database. To fix the end date, run `python generate.py --end 2026-12-12` instead.

```
cd data
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python generate.py
psql "$DATABASE_URL" -f ../db/seeds/001_demo.sql
```

The data ends yesterday, so expiry alerts go stale within days. Regenerate and reload it before a demo.

The repo already has a seed (ending 12 Dec 2026): to use it, skip `generate.py` and run only the `psql` line. Running `generate.py` rewrites the seed, `data/sample_sales.csv` and `data/answer_key.json`; don't commit those changes unless you mean to.

Demo logins: `demo_owner` / `owner123` and `demo_staff` / `staff123`.

What each login can do:

| | Owner | Staff |
|---|---|---|
| See stock, menu, alerts and the closing status | Yes | Yes |
| Add deliveries, count stock, record discards and losses, edit ingredients | Yes | Yes |
| Upload the day's sales | Yes | Yes |
| Delete or replace an upload | Yes | No |
| Edit dishes and recipes, run recipe learning | Yes | No |
| Change opening hours and the closing window | Yes | No |
| Money and reports: cost and margin, waste report, dashboard, sales summaries, change history | Yes | No |

The server checks the role on every request, so staff can't reach owner pages or data even by typing the address; details in [docs/backend.md](docs/backend.md#roles-and-checks).

### 3. ML service

The service runs on http://127.0.0.1:8000, with interactive docs at `/docs`. `requirements-dev.txt` installs the service plus the notebook and the tests; `requirements.txt` alone is the service (what the Docker image installs).

```
cd ml
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload
```

### 4. Web app

After copying, set `DATABASE_URL` and `AUTH_SECRET` in `.env.local` (make a secret with `openssl rand -base64 33`). The app runs on http://localhost:3000.

```
cd web
cp .env.example .env.local
npm install
npm run dev
```

`.env.local` is git-ignored. `ML_SERVICE_URL` points at the ML service from step 3. `ANTHROPIC_API_KEY` is optional: without it, sales summaries are written from a template. The app reads it when it starts.

### Or: run everything with Docker

Instead of steps 3 and 4, Docker Compose can run the whole app in containers: Postgres, a one-off setup (migrations, then the demo seed if the database has no demo business yet), the ML service and the web app. It uses the same database volume as step 1, so data already there is kept. Set `AUTH_SECRET` in `.env` first (`ANTHROPIC_API_KEY` is optional, as above). The app runs on http://localhost:3001, so it never clashes with `npm run dev` on 3000.

```
docker compose --profile app up --build
```

Stop it with Ctrl+C, then `docker compose --profile app down` (the data stays in the volume). In the containers the ML service has no `/docs` page (`MISE_ENV=production`) and is not reachable from your computer, only from the web app.

## Deployment

The live demo runs as two Docker images on Google Cloud Run in Singapore: the web app is public, and the ML service is private (only the web app can call it, with a Google sign-in token). The database is Neon Postgres, secrets are kept in Google Secret Manager, and a nightly GitHub Actions job rebuilds the demo data. Every push to `main` that passes the tests is deployed by GitHub Actions without any stored Google key: each new version is checked on its own address before it gets visitors. How it's built and deployed, the permissions, the cost guards and the live checks are in [docs/deployment.md](docs/deployment.md).

## Tests

| Part | Command | Checks |
|---|---|---|
| Database | `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests.sql` (from `db/`) | 72 constraint tests, rolled back at the end |
| ML service | `pytest` (from `ml/`) | 24 tests |
| Web app | `npm test`, `npm run typecheck`, `npm run lint` (from `web/`) | 488 tests |
| Web app against the real ML service | `npx vitest run tests/ml-contract.test.ts` (from `web/`, with the ML service running and `ML_CONTRACT_URL` set to its address) | 4 contract tests |

The web tests use the database in `web/.env.local`. They need the migrations and the demo seed, create their own small test businesses and remove them afterwards. They never call the ML service or the Claude API (both are replaced by stand-ins); the contract tests are the exception, and they only run when `ML_CONTRACT_URL` is set. GitHub Actions runs every suite on each push and pull request ([docs/deployment.md](docs/deployment.md#automatic-deploys-cicd)).

## Limitations

What the app does not do, or does only roughly. Each one is explained in the docs it belongs to.

**Data and learning**

A real bookkeeping mistake looks like cooking in the daily usage.

A delivery or discard entered after that day's count still counts for that day.

Dishes that always sell together cannot be told apart by recipe learning.

Waste and over-use are valued at today's cost per unit, not the price paid for that delivery.

An ingredient a dish stopped using still counts at its typed-in amount until the owner removes it.

**Forecast**

No deliveries are assumed, and stock about to expire still counts as usable.

Before recipe learning has run, the typed-in amounts are used.

**App**

Desktop first: there are no phone layouts yet.

The closing reminder works only while the app is open; there are no push notifications.

Changing the opening hours also moves the day boundary for old entries.

The g/kg, theme, font and text size choices are per browser, not per account.

**Public demo**

All data is synthetic, and visitors' changes last until the nightly reset.

There is no sign-up, and only the two demo usernames can log in. Any other name is refused before the database is used, so a flood of made-up names costs almost nothing ([docs/security.md](docs/security.md)).

Anyone can use up the day's 30 Claude summaries; after that everyone gets the template.

Anyone can block `demo_owner` for 15 minutes with 5 wrong passwords.

After the ML service has been idle, the first forecast can say "Forecast unavailable" (waking takes about 14 seconds; the forecast waits 5).

## More detail

- [docs/db.md](docs/db.md): migrations, tables, design choices, business day, daily usage view, cost per dish view, sales summaries, constraint tests, demo data, index check, schema diagram, example SQL queries
- [docs/ml.md](docs/ml.md): how recipes are learned, results on the demo data, noise cutoff, forecast, endpoints, how the web app uses it, tests
- [docs/backend.md](docs/backend.md): code layout, database access, login, roles, request checks, API routes, stock rules, CSV upload, recipe learning in the app, report queries, sales summaries, change history, forecast, calling the private ML service, tests
- [docs/deployment.md](docs/deployment.md): how the live demo runs on Cloud Run and Neon, accounts and permissions, settings and secrets, Docker images, deploying by hand, automatic deploys (CI/CD), first data load, money guards, live checks, limits
- [docs/frontend.md](docs/frontend.md): pages, how a page checks the login, g/kg and money formatting, daily closing, reports and dashboard, charts, the sales summary card, the change history page, the forecast on the pages, the closing reminder, appearance (themes, text size, fonts), logo, tests, limits
- [docs/operations.md](docs/operations.md): why a summary fell back to the template, resetting the live demo and the local database, running the tests again, checking the summaries live
- [docs/security.md](docs/security.md): what protects the app, the security review, the demo login names, clickjacking protection, ideas left out and why, known limits
