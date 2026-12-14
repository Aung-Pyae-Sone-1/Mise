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
GitHub Actions (every push to main, after the tests) ──> Artifact Registry, Neon migrations, Cloud Run: deploy
```

| Piece | Where | Why |
|---|---|---|
| Web app (`mise-web`) | Cloud Run, `asia-southeast1` (Singapore) | Runs the Docker image from `web/Dockerfile`; scales to zero when nobody visits |
| ML service (`mise-ml`) | Cloud Run, `asia-southeast1` | Runs `ml/Dockerfile`; private, only the web app may call it |
| Database | Neon Free, Postgres 16, AWS Singapore | Next to the app, because one page runs many small queries |
| Images | Artifact Registry, repository `mise`, Singapore | Private Docker storage next to Cloud Run |
| Secrets | Secret Manager, Singapore | The database address, the login-cookie secret and the Claude key |
| CI/CD | GitHub Actions, `.github/workflows/ci.yml` | The tests on every push and pull request; automatic deploys from `main` ([below](#automatic-deploys-cicd)) |
| Nightly reset | GitHub Actions, `.github/workflows/reset-demo.yml` | Keeps dates and alerts current and undoes visitors' changes ([db.md](db.md#nightly-reset-of-the-live-demo)) |

Project: `mise-4444` (number `435588767686`). Every Cloud Run command below uses region `asia-southeast1`, saved as the default with `gcloud config set run/region asia-southeast1`.

## Accounts and permissions

Each service runs as its own service account with only what it needs. Neither uses Google's default compute account, which has the Editor role on the whole project.

| Account | Runs | May do |
|---|---|---|
| `mise-web@mise-4444.iam.gserviceaccount.com` | `mise-web` | Read the 3 secrets (Secret Manager Secret Accessor, given on each secret, not on the project); call `mise-ml` (Cloud Run Invoker, given on that one service) |
| `mise-ml@mise-4444.iam.gserviceaccount.com` | `mise-ml` | Nothing: the ML service only receives JSON and answers |
| `mise-deployer@mise-4444.iam.gserviceaccount.com` | GitHub Actions deploys | Upload images and deploy the two services; details in [Automatic deploys](#automatic-deploys-cicd) |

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

Normally a merge into `main` deploys by itself ([Automatic deploys](#automatic-deploys-cicd)). By hand, after building and uploading (above), from the project folder, use the same steps as the deploy job. Since the first automatic deploy, traffic is pinned to a named version, so a plain `gcloud run deploy` would create a version that gets **no** visitors:

```
gcloud run deploy mise-ml --image=asia-southeast1-docker.pkg.dev/mise-4444/mise/mise-ml:$TAG --no-traffic --tag=c-$TAG
gcloud run services update-traffic mise-ml --to-latest --remove-tags=c-$TAG
gcloud run deploy mise-web --image=asia-southeast1-docker.pkg.dev/mise-4444/mise/mise-web:$TAG --no-traffic --tag=c-$TAG
gcloud run services update-traffic mise-web --to-latest --remove-tags=c-$TAG
```

Check each version on its tagged address (printed by the deploy) before its `update-traffic`. A redeploy keeps every other setting (accounts, variables, secrets, scaling). The first deploys used:

```
gcloud run deploy mise-ml --image=…/mise-ml:TAG --service-account=mise-ml@mise-4444.iam.gserviceaccount.com --no-allow-unauthenticated --min-instances=0 --max-instances=2 --cpu=1 --memory=512Mi --cpu-boost
gcloud run services add-iam-policy-binding mise-ml --member=serviceAccount:mise-web@mise-4444.iam.gserviceaccount.com --role=roles/run.invoker
```

and, for `mise-web`, the Console ("Deploy container") with: image `mise-web:TAG`, name `mise-web`, region `asia-southeast1`, public access, request-based billing, min 0 / max 2 instances, port 8080, 1 CPU, 512 MiB, startup CPU boost, the 4 plain variables and 3 secrets above, service account `mise-web`.

Service accounts take a moment to appear after they are created: a deploy in the same second can fail with `iam.serviceaccounts.actAs` denied ("or it may not exist"). Waiting a minute fixes it.

## Automatic deploys (CI/CD)

Added in Phase 8 (14 Dec 2026). One workflow, `.github/workflows/ci.yml`, runs on every push and every pull request. Its four test jobs run at the same time on fresh GitHub machines; the deploy job runs only for a push to `main`, and only after all four passed.

| Job | What it does |
|---|---|
| `database` | A throwaway Postgres 16 (a GitHub service container, "trust" login with no password, deleted after the job); the migrations; the 72 constraint tests |
| `ml` | Python 3.14; `requirements-dev.txt`; the 24 ML tests |
| `web` | A throwaway Postgres 16 with the migrations and the demo seed; the 481 web tests, type check, lint and the production build |
| `contract` | The real ML service (`requirements.txt` only, `MISE_ENV=production`) next to the demo seed; the 4 contract tests in `web/tests/ml-contract.test.ts`, which run the web app's own code against it. The other web tests use a stand-in, so they would not notice if the two stopped agreeing on the JSON |
| `changes` | Only on `main`: decides whether the push needs a deploy (docs-only pushes do not, below) |
| `deploy` | Only on `main`: build, check, switch (below) |

Same versions as production: Node 22, Python 3.14, Postgres 16. Every action is pinned to a full commit SHA (with the version in a comment), so a moved tag cannot change what runs. The jobs may only read the repository (`contents: read`), checkout does not keep GitHub's token on disk, and only the deploy job may ask for an ID token (`id-token: write`). Pull requests from forks get no secrets and no Google login.

### How GitHub logs in to Google (no key file)

**Workload Identity Federation.** For each run, GitHub signs a short ID card (an OIDC token) saying which repository, branch, event, workflow and environment it is. Google checks the signature and a rule, then hands out a key for `mise-deployer` that lasts one hour. Nothing that could be stolen is stored in GitHub.

The rule (pool `github`, provider `mise-repo`) accepts a run only if all of these hold: repository id `1458146461` and owner id `101930261` (ids, not names: a deleted or renamed repository's name could be taken by someone else), branch `refs/heads/main`, event `push`, workflow `Aung-Pyae-Sone-1/Mise/.github/workflows/ci.yml@refs/heads/main`, environment `production`. Pull requests, other branches, other workflows and the nightly reset can never get a key.

| Role of `mise-deployer` | Given on | Why |
|---|---|---|
| Workload Identity User | `mise-deployer` itself, for repository id 1458146461 only | GitHub runs from this repository may act as it |
| Artifact Registry Writer | repository `mise` only | Upload images (Writer includes Reader) |
| Cloud Run Developer | services `mise-web` and `mise-ml` only | Deploy new versions and move traffic. It cannot change who may call a service (no `setIamPolicy`), so it can never make `mise-ml` public |
| Service Account User | accounts `mise-web` and `mise-ml` only | A new version runs as those accounts. It gives no other right on them |

Nothing on the project. The deployer cannot read the secrets: Cloud Run reads them as `mise-web` when an instance starts. Known limit: whoever can push to `main` can ship code that runs as `mise-web`, and so reaches what `mise-web` reaches; that is true of any automatic deploy, which is why `main` is protected (below). Cloud Run Developer on a service also allows deleting it.

**GitHub settings.** The environment `production` may only be used from `main` and holds the secret `DEMO_DATABASE_URL_DIRECT` (Neon's direct address, used by the deploy and the nightly reset). A ruleset on `main`: changes only through a pull request (0 approvals, so a single developer can merge) whose `database`, `ml`, `web` and `contract` checks passed; no force pushes; `main` cannot be deleted.

Set up on 14 Dec 2026 with (from any folder):

```
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com iam.googleapis.com
gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc mise-repo --location=global --workload-identity-pool=github --display-name="Mise repository" --issuer-uri="https://token.actions.githubusercontent.com" --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository=assertion.repository,attribute.ref=assertion.ref,attribute.environment=assertion.environment" --attribute-condition="assertion.repository_id == '1458146461' && assertion.repository_owner_id == '101930261' && assertion.ref == 'refs/heads/main' && assertion.event_name == 'push' && assertion.workflow_ref == 'Aung-Pyae-Sone-1/Mise/.github/workflows/ci.yml@refs/heads/main' && assertion.environment == 'production'"
gcloud iam service-accounts create mise-deployer --display-name="Deploys Mise from GitHub Actions"
gcloud iam service-accounts add-iam-policy-binding mise-deployer@mise-4444.iam.gserviceaccount.com --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/435588767686/locations/global/workloadIdentityPools/github/attribute.repository_id/1458146461"
gcloud artifacts repositories add-iam-policy-binding mise --location=asia-southeast1 --member=serviceAccount:mise-deployer@mise-4444.iam.gserviceaccount.com --role=roles/artifactregistry.writer
gcloud run services add-iam-policy-binding mise-web --region=asia-southeast1 --member=serviceAccount:mise-deployer@mise-4444.iam.gserviceaccount.com --role=roles/run.developer
gcloud run services add-iam-policy-binding mise-ml --region=asia-southeast1 --member=serviceAccount:mise-deployer@mise-4444.iam.gserviceaccount.com --role=roles/run.developer
gcloud iam service-accounts add-iam-policy-binding mise-web@mise-4444.iam.gserviceaccount.com --member=serviceAccount:mise-deployer@mise-4444.iam.gserviceaccount.com --role=roles/iam.serviceAccountUser
gcloud iam service-accounts add-iam-policy-binding mise-ml@mise-4444.iam.gserviceaccount.com --member=serviceAccount:mise-deployer@mise-4444.iam.gserviceaccount.com --role=roles/iam.serviceAccountUser
```

### What the deploy job does

1. Log in to Google as `mise-deployer` (the ID card above).
2. Build and upload both images with the same commands as a deploy by hand: `linux/amd64` (GitHub's machine is amd64, so nothing is emulated), `--provenance=false`, the revision label, `SITE_URL` for the web image, the short commit as the tag.
3. Check the database secret without printing it: Neon's direct address (no `-pooler`), Postgres 16, the Mise migrations and the demo business present. Then `node migrate.js`: new migrations only, never the nightly reset. The migrations run *before* the new code, so they must work with the old code too ([db.md](db.md#migrations)).
4. `mise-ml`: deploy **without traffic** (`--no-traffic`) under a tag (`c-` and the short commit), which gives the new version its own address. Check it there: `/health` without a token must answer `403` (the service is still private) and with the deployer's ID token `{"status":"ok"}`. The token's audience is the ML service's main address, as Cloud Run requires even for a tagged address. Then switch all traffic to that version and remove the tag.
5. `mise-web`: the same, checked on its own address: `/api/health` (it starts, reads the secrets, reaches Neon), `/login` answers `200`, `/inventory` answers `307` to `/login`, `POST /api/ml/wake` answers `204`. Logging in cannot be checked there: Auth.js sends the browser to the main address (`AUTH_URL`), which still serves the old version. Then switch all traffic and remove the tag.
6. Check `/api/health` on the live address.

**Docs-only pushes skip the deploy** (added 14 Dec 2026). The `changes` job compares the push with where `main` was before it (`github.event.before`). If every changed file is a `*.md` file or lies under `docs/` (screenshots included), the deploy job is skipped: the app never reads those files. The four test jobs still run, so a pull request's required checks always report (a `paths-ignore` filter would have left docs PRs waiting for checks that never come). When the earlier commit cannot be found, it deploys. One edge: if a code deploy failed and the next push changes only docs, nothing is deployed; re-run the failed run (Actions → the run → Re-run all jobs) or merge the fix.

ML goes first because the web app always calls the ML service's main address: new web code is checked against the new ML service. Deploys never overlap (a concurrency group), and one is never cut off halfway.

**If a check fails,** the job stops before the switch: visitors keep the old version, and nothing needs undoing. If the web check fails after the ML switch, the live site runs the new ML service with the old web app, so ML changes must stay backward compatible too. A failed version keeps its tag (its own address) for looking into; remove it with `gcloud run services update-traffic SERVICE --remove-tags=TAG`.

**If a problem shows up after the switch,** roll forward (decided 14 Dec 2026): fix it, or `git revert` the commit, and merge; CI/CD deploys the fix in about 10 minutes. Switching traffic back to the previous version by hand is possible only while its image still exists:

```
gcloud run revisions list --service=mise-web --region=asia-southeast1 --format="table(name,active)"
gcloud run services update-traffic mise-web --region=asia-southeast1 --to-revisions=REVISION=100
```

The cleanup rule deletes older images after about a day, and Cloud Run keeps its own copy of an image only while a serving version uses it, so this is reliable only for a version that served shortly before.

## First data load

The nightly job only runs from `main`, so the first load was done by hand from the Mac, with Neon's **direct** address typed in without showing it (`read -rs`), from `db/`:

```
read -rs NEON_DIRECT
export DATABASE_URL="$NEON_DIRECT"
node migrate.js
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f reset_demo.sql
```

Result: 18 migrations applied; 1 business, 2 users, 612 sales, last sale 12 Dec 2026 (the committed seed). The nightly job needs the same direct address as the secret `DEMO_DATABASE_URL_DIRECT` (first a repository secret; since Phase 8 a secret of the GitHub environment `production`: Settings → Environments → production).

The secret was added on 14 Dec 2026 and the job was run once by hand (Actions → Reset demo data → Run workflow, branch `main`): green in 29 seconds, all 18 migrations skipped (already applied), and the newest upload on the live site was 13 Dec 2026 (yesterday in Bangkok).

## Money guards

| Guard | What it does |
|---|---|
| Max 2 instances per service | A flood of requests cannot start more copies: the site gets slower instead of the bill bigger |
| Min 0 instances | Nothing runs, and nothing is billed, while nobody visits |
| Spend cap on Cloud Run (฿150, about $4.5) | Google pauses new Cloud Run requests in the project when the month's estimated cost reaches it, until the 1st of the next month or until lifted by hand. It counts list price without the free tier or credits, so it triggers early rather than late |
| Alerts-only budget (฿150, the billing account) | Emails at 50%, 90% and 100% of the real bill |
| Claude: 30 calls per business per day (5 until 14 Dec 2026; about $0.01 a day at most) | Then summaries use the template ([backend.md](backend.md)) |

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
| Owner in the browser | Every page; the forecast on Inventory and recipe learning (both through the private ML service); the sample sales file; a Month summary written by Claude; the template with "today's Claude summaries are used up" after 5 calls (the limit was 5 then) |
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

- Anyone can use up the day's 30 Claude summaries; after that everyone gets the template until the next business day.
- Anyone can block `demo_owner` for 15 minutes with 5 wrong passwords.
- Visitors' changes stay until the nightly reset.
- The first forecast after the ML service has been idle says "Forecast unavailable": waking up takes about 14 seconds and the forecast waits 5. The timeout stays 5 seconds so a page never hangs. Since Phase 8 opening the login page wakes the service (`POST /api/ml/wake`), so this mostly hits visitors who come back with a login cookie and skip the login page.
