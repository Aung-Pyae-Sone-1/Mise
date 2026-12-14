<p><img src="web/app/icon.svg" width="72" height="72" alt="Mise logo: four tiles, one of them a basil leaf"></p>

# Mise

[![CI/CD](https://github.com/Aung-Pyae-Sone-1/Mise/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Aung-Pyae-Sone-1/Mise/actions/workflows/ci.yml)

Restaurant inventory web app with a machine-learning service that learns how much of each ingredient every dish really uses, from the restaurant's own stock and sales history. It shows cost, waste and expiry alerts, forecasts when stock will run out, and uses Claude to write plain-language sales summaries (our SQL computes every number; Claude only writes the words).

The name comes from *mise en place*, the chef's term for "everything in its place".

The web app and the ML service each run in their own Docker image on Google Cloud Run. A GitHub Actions CI/CD workflow tests every change, then builds the images, updates the database and puts each new version live only after it passes its checks.

**Live demo: https://mise-web-435588767686.asia-southeast1.run.app** (log in as `demo_owner` / `owner123` or `demo_staff` / `staff123`; the synthetic data is rebuilt every night).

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
| `docs/` | Details for each part: [database](docs/db.md), [ML service](docs/ml.md), [backend](docs/backend.md), [frontend](docs/frontend.md), [deployment](docs/deployment.md), [retrying and testing again](docs/retry_test_again.md) |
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

The data ends on the day it was generated, so expiry alerts go stale within days. Regenerate and reload it before a demo.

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
| Web app | `npm test`, `npm run typecheck`, `npm run lint` (from `web/`) | 481 tests |
| Web app against the real ML service | `npx vitest run tests/ml-contract.test.ts` (from `web/`, with the ML service running and `ML_CONTRACT_URL` set to its address) | 4 contract tests |

The web tests use the database in `web/.env.local`. They need the migrations and the demo seed, create their own small test businesses and remove them afterwards. They never call the ML service or the Claude API (both are replaced by stand-ins); the contract tests are the exception, and they only run when `ML_CONTRACT_URL` is set. GitHub Actions runs every suite on each push and pull request ([docs/deployment.md](docs/deployment.md#automatic-deploys-cicd)).

## More detail

- [docs/db.md](docs/db.md): migrations, tables, design choices, business day, daily usage view, cost per dish view, sales summaries, constraint tests, demo data, index check
- [docs/ml.md](docs/ml.md): how recipes are learned, results on the demo data, noise cutoff, forecast, endpoints, how the web app uses it, tests
- [docs/backend.md](docs/backend.md): code layout, database access, login, roles, request checks, API routes, stock rules, CSV upload, recipe learning in the app, report queries, sales summaries, change history, forecast, calling the private ML service, tests
- [docs/deployment.md](docs/deployment.md): how the live demo runs on Cloud Run and Neon, accounts and permissions, settings and secrets, Docker images, deploying by hand, automatic deploys (CI/CD), first data load, money guards, live checks, limits
- [docs/frontend.md](docs/frontend.md): pages, how a page checks the login, g/kg and money formatting, daily closing, reports and dashboard, charts, the sales summary card, the change history page, the forecast on the pages, the closing reminder, appearance (themes, text size, fonts), logo, tests, limits
- [docs/retry_test_again.md](docs/retry_test_again.md): why a summary fell back to the template, resetting the live demo and the local database, running the tests again, checking the summaries live
