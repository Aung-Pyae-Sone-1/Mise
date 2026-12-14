# Deployment

Built in Phase 7 (13–14 Dec 2026). The live demo runs on Google Cloud Run in Singapore, with a Neon Postgres database next to it.

Live: **https://mise-web-435588767686.asia-southeast1.run.app** (logins `demo_owner` / `owner123` and `demo_staff` / `staff123`; all data is synthetic and rebuilt every night).

## How it runs

```
Browser ──https──> mise-web (Cloud Run, public)
                     │  runs as service account mise-web
                     ├──> Neon Postgres 16 (pooled connection)
                     ├──> mise-ml (Cloud Run, private) ── with a Google ID token
                     └──> Claude API (sales summary text only)

GitHub Actions (03:00 Bangkok, every night) ──> Neon (direct connection): rebuild the demo data
```

| Piece | Where | Why |
|---|---|---|
| Web app (`mise-web`) | Cloud Run, `asia-southeast1` (Singapore) | Runs the Docker image from `web/Dockerfile`; scales to zero when nobody visits |
| ML service (`mise-ml`) | Cloud Run, `asia-southeast1` | Runs `ml/Dockerfile`; private, only the web app may call it |
| Database | Neon Free, Postgres 16, AWS Singapore | Next to the app, because one page runs many small queries |
| Images | Artifact Registry, repository `mise`, Singapore | Private Docker storage next to Cloud Run |
| Secrets | Secret Manager, Singapore | The database address, the login-cookie secret and the Claude key |
| Nightly reset | GitHub Actions, `.github/workflows/reset-demo.yml` | Keeps dates and alerts current and undoes visitors' changes ([db.md](db.md#nightly-reset-of-the-live-demo)) |

Project: `mise-4444` (number `435588767686`). Every Cloud Run command below uses region `asia-southeast1`, saved as the default with `gcloud config set run/region asia-southeast1`.

## Accounts and permissions

Each service runs as its own service account with only what it needs. Neither uses Google's default compute account, which has the Editor role on the whole project.

| Account | Runs | May do |
|---|---|---|
| `mise-web@mise-4444.iam.gserviceaccount.com` | `mise-web` | Read the 3 secrets (Secret Manager Secret Accessor, given on each secret, not on the project); call `mise-ml` (Cloud Run Invoker, given on that one service) |
| `mise-ml@mise-4444.iam.gserviceaccount.com` | `mise-ml` | Nothing: the ML service only receives JSON and answers |

- `mise-web` is public ("Allow public access"; Cloud Run records it as `invoker-iam-disabled: 'true'`).
- `mise-ml` is private (`--no-allow-unauthenticated`): Google refuses every call without a valid ID token before it reaches our code. The web app gets the token from the metadata server ([backend.md](backend.md#calling-the-private-ml-service)); no key file exists anywhere.
- FastAPI's `/docs`, `/redoc` and `/openapi.json` are off in the image (`MISE_ENV=production`).

## Settings of the web app

Secrets come from Secret Manager (version `latest`, read when an instance starts) and reach the app as ordinary environment variables, so the code is the same as locally. Cloud Run's own settings hold only the secrets' **names**.

| Variable | Kind | Value |
|---|---|---|
| `DATABASE_URL` | secret `mise-database-url` | Neon's **pooled** address (host with `-pooler`) |
| `AUTH_SECRET` | secret `mise-auth-secret` | Its own random value (`openssl rand -base64 33`), not the local one |
| `ANTHROPIC_API_KEY` | secret `mise-anthropic-key` | The Claude key |
| `AUTH_TRUST_HOST` | plain | `true`. Auth.js trusts the host by itself only on Vercel; without this every login is refused (`UntrustedHost`) |
| `AUTH_URL` | plain | The live address. Inside the container the server only knows itself as `0.0.0.0:8080`; without this, Auth.js sends the browser there after logging in or out |
| `SITE_URL` | plain, and a build value | The live address, used for the link preview (`opengraph-image`) |
| `ML_SERVICE_URL` | plain | `https://mise-ml-ri3t5cstra-as.a.run.app` (useless without a token) |

`proxy.ts` needs none of these: its redirect is relative (`Location: /login`).

To change a secret (for example a new Neon password): add a new version in Secret Manager, then deploy a new revision so new instances read it.

**Never run `gcloud run services describe` on these services without `--format`**: it prints every setting. With the secrets in Secret Manager it shows only their names, but the habit protects against a value ever being typed in as a plain setting.

## Neon

- The app uses the **pooled** address (many short connections share a few real ones).
- `migrate.js` and the nightly reset use the **direct** address: the migration runner holds a session-level advisory lock, which a pooled connection can lose between statements.
- The app's SQL works through the pool: no session `SET`s, no named prepared statements, and the advisory locks are transaction-level (`pg_advisory_xact_lock`).
- Free plan: the database scales to zero after 5 idle minutes; the first query after that wakes it (a short delay).
- `node migrate.js` prints a yellow warning about `sslmode=require`: our `pg` 8 treats it as the strictest mode (`verify-full`) and warns that `pg` 9 will make it weaker. The address is left as it is, because psql (used by the reset) would need a certificate file with `verify-full`.

## Images

Built on the Mac (arm64) for Cloud Run (amd64), from the project folder, with the commit as the tag and in the label:

```
git status --short
TAG=$(git rev-parse --short HEAD)
REV=$(git rev-parse HEAD)
docker buildx build --platform linux/amd64 --provenance=false --label org.opencontainers.image.revision=$REV -t asia-southeast1-docker.pkg.dev/mise-4444/mise/mise-ml:$TAG --push ml
docker buildx build --platform linux/amd64 --provenance=false --label org.opencontainers.image.revision=$REV --build-arg SITE_URL=https://mise-web-435588767686.asia-southeast1.run.app -t asia-southeast1-docker.pkg.dev/mise-4444/mise/mise-web:$TAG --push web
```

- `git status --short` must print nothing, so the image is exactly the committed code.
- `--provenance=false`: without it, Docker Desktop uploads three entries per image (an index, the image and a build "receipt"). The cleanup rule below counts entries, and could keep the index and delete the real image.
- `--build-arg SITE_URL=…`: the web address is known in advance (Cloud Run's deterministic address `https://SERVICE-PROJECT_NUMBER.REGION.run.app`), so the image is built once.
- The emulated amd64 build and the upload are slow from the Mac (the first web image took about 20 minutes, mostly uploading).

**Cleanup rule** on the repository (keeps storage under the free 0.5 GB): delete entries older than a day, but always keep the newest version of each image. A keep rule wins over a delete rule.

```
[
  {"name": "delete-old", "action": {"type": "Delete"}, "condition": {"tagState": "any", "olderThan": "1d"}},
  {"name": "keep-newest", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 1}}
]
```

Applied with `gcloud artifacts repositories set-cleanup-policies mise --location=asia-southeast1 --policy=FILE --no-dry-run`.

## Deploying a new version

After building and uploading (above), from the project folder:

```
gcloud run deploy mise-ml --image=asia-southeast1-docker.pkg.dev/mise-4444/mise/mise-ml:$TAG
gcloud run deploy mise-web --image=asia-southeast1-docker.pkg.dev/mise-4444/mise/mise-web:$TAG
```

A redeploy keeps every other setting (accounts, variables, secrets, scaling). The first deploys used:

```
gcloud run deploy mise-ml --image=…/mise-ml:TAG --service-account=mise-ml@mise-4444.iam.gserviceaccount.com --no-allow-unauthenticated --min-instances=0 --max-instances=2 --cpu=1 --memory=512Mi --cpu-boost
gcloud run services add-iam-policy-binding mise-ml --member=serviceAccount:mise-web@mise-4444.iam.gserviceaccount.com --role=roles/run.invoker
```

and, for `mise-web`, the Console ("Deploy container") with: image `mise-web:TAG`, name `mise-web`, region `asia-southeast1`, public access, request-based billing, min 0 / max 2 instances, port 8080, 1 CPU, 512 MiB, startup CPU boost, the 4 plain variables and 3 secrets above, service account `mise-web`.

Service accounts take a moment to appear after they are created: a deploy in the same second can fail with `iam.serviceaccounts.actAs` denied ("or it may not exist"). Waiting a minute fixes it.

## First data load

The nightly job only runs from `main`, so the first load was done by hand from the Mac, with Neon's **direct** address typed in without showing it (`read -rs`), from `db/`:

```
read -rs NEON_DIRECT
export DATABASE_URL="$NEON_DIRECT"
node migrate.js
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f reset_demo.sql
```

Result: 18 migrations applied; 1 business, 2 users, 612 sales, last sale 12 Dec 2026 (the committed seed). The nightly job needs the same direct address as the repository secret `DEMO_DATABASE_URL_DIRECT` (GitHub → Settings → Secrets and variables → Actions).

The secret was added on 14 Dec 2026 and the job was run once by hand (Actions → Reset demo data → Run workflow, branch `main`): green in 29 seconds, all 18 migrations skipped (already applied), and the newest upload on the live site was 13 Dec 2026 (yesterday in Bangkok).

## Money guards

| Guard | What it does |
|---|---|
| Max 2 instances per service | A flood of requests cannot start more copies: the site gets slower instead of the bill bigger |
| Min 0 instances | Nothing runs, and nothing is billed, while nobody visits |
| Spend cap on Cloud Run (฿150, about $4.5) | Google pauses new Cloud Run requests in the project when the month's estimated cost reaches it, until the 1st of the next month or until lifted by hand. It counts list price without the free tier or credits, so it triggers early rather than late |
| Alerts-only budget (฿150, the billing account) | Emails at 50%, 90% and 100% of the real bill |
| Claude: 5 calls per business per day | Then summaries use the template ([backend.md](backend.md)) |

Cloud Run's free allowance each month (requests, CPU and memory time), Artifact Registry's free 0.5 GB, 3 secrets in Secret Manager (6 versions free), Neon Free and GitHub Actions keep a portfolio demo at no cost.

## Live checks (14 Dec 2026)

| Check | Result |
|---|---|
| `/inventory` without a login | `307 -> …/login` |
| `/login` | `200` |
| `/api/health` | `{"status":"ok"}`: the app reached Neon with the address from Secret Manager |
| Link preview | `og:image` points at the live address |
| `mise-ml` `/health` without a token | `403` |
| `mise-ml` `/health` with a token | `{"status":"ok"}`; `/docs` gives `404` |
| Owner in the browser | Every page; the forecast on Inventory and recipe learning (both through the private ML service); the sample sales file; a Month summary written by Claude; the template with "today's Claude summaries are used up" after 5 calls |
| Logging out | Lands on `…run.app/logged-out` (the `AUTH_URL` check) |
| Staff in the browser | No Reports link and no money; `/reports` sends them home |
| Settings | `mise-web` runs as `mise-web`, `maxScale: '2'`, startup CPU boost, 1 CPU, 512 MiB; the 3 secrets appear only as names |
| Logs | No warnings or errors from these tests (`gcloud logging read … severity>=WARNING`) |
| ML service, awake | `/health` answers in 0.19–0.32 s |
| ML service, waking up (after a long idle period) | `/health` answered in 13.9 s; called again at once, 0.27 s |

The wake-up time is above the 5 seconds the forecast waits (`web/lib/ml.ts`): Cloud Run first starts a container, then Python loads pandas, numpy and scipy before the service can answer. It was measured from the Mac with the student's own Google login (an owner may call the private service), once after a long quiet period and then again at once:

```
ML_URL=https://mise-ml-ri3t5cstra-as.a.run.app
curl -s -o /dev/null -w "cold: %{http_code} in %{time_total}s\n" -H "Authorization: Bearer $(gcloud auth print-identity-token)" $ML_URL/health
curl -s -o /dev/null -w "warm: %{http_code} in %{time_total}s\n" -H "Authorization: Bearer $(gcloud auth print-identity-token)" $ML_URL/health
```

The token is made before `curl` starts, so `time_total` is the call alone.

## Known limits of the public demo

- Anyone can use up the day's 5 Claude summaries; after that everyone gets the template until the next business day.
- Anyone can block `demo_owner` for 15 minutes with 5 wrong passwords.
- Visitors' changes stay until the nightly reset.
- The first forecast after the ML service has been idle says "Forecast unavailable": waking up takes about 14 seconds and the forecast waits 5. The timeout stays 5 seconds so a page never hangs; Phase 8 adds an early wake-up.
- Deploys are done by hand from the Mac (Phase 8 adds CI/CD).
