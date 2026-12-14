# Retry and test again

How to find out why a sales summary fell back to the template, how to reset the
demo data and the Claude limit (live and on your Mac), and how to run the tests
again. Every command below says which folder to run it from. None of them prints
a secret.

## 1. Why did a summary say "Claude could not be reached"?

That message covers every failed call to Claude (`api_error`), not only a network
problem. The web app writes one short line to its log for each failure, never the
key or the answer itself:

| Log line | What happened | What to do |
|---|---|---|
| `Claude API not reachable: TimeoutError` | No answer within 20 seconds, or a network error | Try again later |
| `Claude API answered 401` | The key in Secret Manager is wrong or revoked | Add a new version of the secret `mise-anthropic-key`, then deploy |
| `Claude API answered 429` | Too many requests at once for the account's rate limit | Wait a minute, then try again |
| `Claude API answered 529` | Anthropic is overloaded | Try again later |
| `Claude API did not finish its answer: max_tokens` | The answer was cut off at the token limit | See below (fixed on 14 Dec 2026) |
| `Claude API did not finish its answer: refusal` | Claude declined the request | Read the facts that were sent; it should not happen with sales numbers |
| `Claude API answer was empty or too long: N characters` | No text, or more than 2,000 characters | Check the instruction in `web/lib/llm.ts` |
| `Claude's summary used numbers that are not in the facts: …` | The number check threw the text away (shown as a different reason on the card) | Nothing: the template is the safe answer |

Read the last two hours of these lines (from any folder):

```
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="mise-web" AND textPayload:"Claude"' --freshness=2h --limit=20 --format="value(timestamp,textPayload)"
```

Times are UTC: add 7 hours for Bangkok.

**Found on 14 Dec 2026:** every failure was `max_tokens`. Claude Haiku 5.5 "thinks"
before answering unless the request turns it off, and the thinking counts toward the
400-token limit. The larger Week facts made it think until the limit was used up,
before any text. Fixed in `web/lib/llm.ts` with `thinking: { type: "disabled" }`:
writing sentences from finished facts needs no thinking.

A template summary can be written again with **Try Claude again** on the card. Each
try uses one of the 30 Claude calls of the day.

## 2. Reset the live demo (data, summaries and the Claude limit)

Use the reset workflow. It runs the same tested script as every night, in one
transaction, and never shows the database address.

1. On GitHub, open **Actions**.
2. Click **Reset demo data** in the list on the left.
3. Click **Run workflow**, leave **Branch: main**, and click **Run workflow** again.
4. Wait for the green tick (about 30 seconds).

What it clears: every business table, so the demo data (rebuilt to end yesterday),
the saved sales summaries, today's Claude call count (`llm_usage`), blocked logins
and anything visitors changed. The migrations stay applied.

Do not change the live database by hand with `psql`.

## 3. Reset your local database (on your Mac)

From the project folder, load the local database address into the terminal first
(the value is not printed):

```
export $(grep '^DATABASE_URL=' .env)
```

Only the Claude limit (today's call count):

```
psql "$DATABASE_URL" -c "DELETE FROM llm_usage"
```

The saved summaries too, so they can be written again:

```
psql "$DATABASE_URL" -c "DELETE FROM sales_summaries"
```

Everything back to the committed demo seed (ends 12 Dec 2026). This deletes all
local businesses, so use it only on your local database, from the `db` folder:

```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f reset_demo.sql
```

## 4. Run the tests again

The tests never need a reset: CI gives every run a fresh, empty Postgres, and the
web tests create their own small test businesses and remove them afterwards.

**On GitHub:** open the run in **Actions** and click **Re-run all jobs**. On `main`
that also deploys again, unless the commit only changed docs.

**On your Mac,** with the local database running (`docker compose up -d`) and its
address loaded as in section 3:

From `db/` (72 constraint tests):

```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests.sql
```

From `ml/` (24 tests), with its virtual environment active:

```
pytest
```

From `web/` (481 tests, type check, lint):

```
npm test
```

```
npm run typecheck
```

```
npm run lint
```

The 4 contract tests need the real ML service running (step 3 of the README's local
setup). From `web/`:

```
ML_CONTRACT_URL=http://127.0.0.1:8000 npx vitest run tests/ml-contract.test.ts
```

They check the documented demo results, so they expect the committed demo seed
(section 3, last command).

## 5. Check the summaries on the live site

1. Reset the live demo (section 2), so today's 30 Claude calls are free again.
2. Log in as `demo_owner`.
3. On the dashboard's Sales summary card, open Day, Week and Month and press
   **Generate summary** on each.
4. Each should say "Written by Claude". If one says "Written from a template",
   read the log (section 1) to see why.
