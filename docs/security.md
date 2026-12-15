# Security

What protects Mise, what a security review checked, the two changes it led to, and why the other ideas were left out.

## What already protects the app

| Risk | Protection | Details |
|---|---|---|
| SQL injection (typed text run as SQL) | Every query uses parameters (`$1, $2`); typed text is never joined into SQL | [backend.md](backend.md#database-access) |
| Doing what your role may not | Every API route checks the role in the database on every request; hiding a button is never the protection | [backend.md](backend.md#roles-and-checks) |
| Seeing another business's data | Every query filters by the user's business; another business's row answers 404 | [backend.md](backend.md#roles-and-checks) |
| Bad or huge requests | Zod checks every body and refuses unknown fields; bodies are limited to 64 KB (2 MB for a sales file) | [backend.md](backend.md) |
| Guessing passwords | bcrypt, one message for every failure, and a 15-minute block after 5 wrong tries | [backend.md](backend.md#login) |
| A formula in a downloaded CSV | Fields starting with `=`, `+`, `-` or `@` get an apostrophe in front | [backend.md](backend.md) |
| Leaked secrets | Secrets live in Google Secret Manager, never in the repo or the images; no Google key files | [deployment.md](deployment.md) |
| Calls to the ML service from outside | The ML service is private: only the web app's Google account may call it | [deployment.md](deployment.md#accounts-and-permissions) |
| A big cloud bill | A ฿150 spend cap on Cloud Run, at most 2 instances per service, budget emails | [deployment.md](deployment.md) |

## The review

- **Code:** login, role checks, every API route, every SQL file, the file upload, the ML and Claude calls, the Dockerfiles and the GitHub workflows were read.
- **Dependencies:** `npm audit` (web and db) and `pip-audit` (ML service) found no known vulnerabilities.
- **Live site:** only looked at, without logging in. No password guessing (it would block the demo account) and no flood of requests (it could reach the spend cap).

It found no critical or high-risk problem. It led to two changes.

## Change 1: only the two demo names can log in

**What:** This version of Mise is a public demo with two accounts, `demo_owner` and `demo_staff`, and no sign-up. Any other username is refused at once, with the usual "Wrong username or password".

**Why:** The login page must be open to everyone, and every login try runs bcrypt, which is slow on purpose (about a quarter of a second of CPU). Before this change, someone could send many tries, each with a new made-up name: every one cost a full bcrypt check and a database write, and none was ever blocked. Kept up for long enough, that could slow the site down and reach the spend cap, which pauses the site until the next month.

**How it works:**

1. The name is trimmed and compared without capitals, so `Demo_Owner` still logs in.
2. Not a demo name: refused. No database, no bcrypt, and it is not counted.
3. A demo name: the normal check, with the 5-tries block as before.

A made-up name now costs almost nothing, and the two real names are protected by the block.

**Trade-off:** A made-up name gets its answer faster than a demo name, so the speed shows which names are real. That doesn't matter here: the two names are printed on the login page. The plan's earlier rule (every unknown name checked against a dummy hash and counted, so nothing reveals which names exist) is the right one for a real restaurant, and comes back with the Team feature.

**Before adding more accounts** (the Team feature): remove the check in `web/lib/auth/demo-logins.ts`, or new accounts cannot log in.

**Code:** `web/lib/auth/demo-logins.ts`, used by `web/lib/auth/verify-login.ts`.

## Change 2: clickjacking protection

**What:** Every response now carries two headers that tell the browser never to show Mise inside a frame on another website:

| Header | Meaning |
|---|---|
| `Content-Security-Policy: frame-ancestors 'none'` | The current rule |
| `X-Frame-Options: DENY` | The older rule, for older browsers |

**Why (clickjacking):**

1. A bad website shows a button, for example "Win a free coffee".
2. Behind it, in an invisible frame, it loads Mise, lined up so a Mise button sits right under theirs.
3. The visitor is logged in to Mise in the same browser, so the hidden page is logged in as them.
4. The click lands on the hidden Mise button.

With these headers, step 2 fails: the browser refuses to show Mise in the frame.

**What changes for visitors:** nothing. Pages, logins, links and link previews work as before. The only thing no longer possible is showing the live site inside a frame on another page.

**Code:** `headers()` in `web/next.config.ts`.

## Looked at and left out

| Idea | Why it was left out |
|---|---|
| Limit login tries per visitor (IP address) | Change 1 already removes the expensive tries. Per-address limits are also easy to get around with many addresses, and can hit people who share one (mobile networks, office Wi-Fi) |
| Slow down calls to `/api/ml/wake` (the public wake-up route) | One quick health call each; the spend cap and the 2-instance limit keep the cost small |
| A protective service in front (Cloudflare, Google Cloud Armor) | The only real stop for a flood of any page, but it costs money or needs an own domain; too much for a demo |
| Hide the `X-Powered-By: Next.js` header | The public repo already says it uses Next.js |
| Require JSON on every API request (CSRF, forged form posts) | Already safe: the login cookie is `SameSite=Lax`, and `*.run.app` is on the Public Suffix List, so other Cloud Run apps count as other sites |
| Stop dish names from steering Claude (prompt injection) | Only owners see summaries, the number check refuses invented numbers, the text is shown as plain text, and the demo resets every night |
| A full Content Security Policy (which scripts may run) | Strongest protection against injected scripts, but the theme script and Next.js's own inline scripts would need hashes or nonces, and nonces fight the cached pages (`cacheComponents`). A mistake breaks pages without a message |
| HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy` | Little gain here: `.app` addresses are HTTPS-only in every browser already, Mise serves no visitors' files, browsers already trim the referrer, and Mise uses no camera, microphone or location |

## Not done yet

- **Automatic dependency updates (Dependabot):** a pull request whenever a security fix comes out for a package Mise uses. Recommended, because `next-auth` is a beta.

## Known limits

- Anyone can block `demo_owner` for 15 minutes with 5 wrong passwords (the names are public).
- A big enough flood of **any** page still costs money; only a protective service in front would stop it. The spend cap keeps the worst case at ฿150 and a paused site.

## Tests

| File | What it checks |
|---|---|
| `web/tests/demo-logins.test.ts` | Exactly the two demo names, capitals ignored, look-alike names refused; a made-up name is refused without the database and not counted; a demo name is still checked |
| `web/tests/verify-login.test.ts`, `web/tests/login-limit.test.ts` | The login check and the 5-tries block (the limit tests use temporary users, so they let every name through) |
| `web/tests/security-headers.test.ts` | Both frame headers on every path |

Each test was checked by breaking the rule on purpose and watching it fail.
