# BudgetBrain

A payday-aware spending safety tool with optional AI-assisted entry. It answers one question: **what can I spend before my next payday after protecting essential costs?**

> Manual balance snapshot. Fictional demo scenarios. No live bank connection.
> This is a portfolio prototype, not financial advice or a guarantee that a purchase is safe.

## What the number means

```text
Safe to Spend = entered current balance
              - protected expense occurrences from today through payday
              - safety buffer
```

Expected pay is **not** added to today's balance. For variable wages, enter a conservative estimate. The payday check-in records actual pay and the balance you have reconciled **after** it arrives; it never adds pay to that balance again. Variable-income estimates become the lower of the previous estimate and actual receipt (including zero). A higher receipt does not raise the estimate automatically. If payday is delayed, change its date so the longer window includes additional bills.

- Weekly and fortnightly schedules retain their anchor across pay cycles.
- Monthly schedules clamp to the month's last day without losing the original anchor: January 31 → February 28 → March 31.
- Paused, optional, unreviewed and out-of-window expenses do not reduce the allowance. The dashboard lists exclusions and their reasons.
- Negative results show a shortfall. A past/unconfirmed payday blocks spending guidance.
- Calendar boundaries use **Australia/Sydney**, including daylight saving. Bills due on payday are included; future income is excluded.
- Daily allowance rounds down to the nearest cent.
- The authoritative calculation and purchase checks use integer cents. PostgreSQL still stores exact `Decimal` amounts; legacy API dollar fields and non-core analytics remain. This is **not** an application-wide integer-storage migration.
- The server supplies the result. AI may narrate it or propose entry fields for review; AI does not determine the allowance.

The ledger and manual balance update separately: entering or importing a transaction does not silently adjust the balance. When logging a purchase from the dashboard, choose whether to deduct it from the entered balance. If the balance already includes that purchase, choose the ledger-only option. Demo history uses uneven wages, refunds, merchant references, utility bills and a late-payroll scenario; those rows are fictional, not a reconciled bank statement.

## Run locally

Requirements: Node.js 22, npm, PostgreSQL 17 (or Docker Desktop).

From the repository directory containing this README:

```sh
npm ci --prefix server
npm ci --prefix client
docker compose up -d postgres
```

Copy `server/.env.example` to `server/.env` and configure:

| Variable | Local value |
| --- | --- |
| DATABASE_URL | postgresql://budgetbrain:budgetbrain@localhost:5432/budgetbrain |
| JWT_SECRET | Your own randomly generated value, at least 32 characters |
| CLIENT_URL | http://localhost:5173 |
| SERVER_URL | http://localhost:5000 |
| AI_FEATURES_ENABLED | false |
| GEMINI_OCR_ENABLED | false |

The Docker username/password above are **local-only examples**, never production credentials. Leave optional provider keys empty. Generate a secret with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

```sh
npm run db:deploy
npm run server:dev
```

In another terminal:

```sh
npm run client:dev
```

Open http://localhost:5173 and register. On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

Optional: `npm run db:seed` creates fictional data for `demo@budgetbrain.local` / `DemoPassword123`. **Seeding resets that demo account's records and password.** Do not seed a live environment or a demo account you want to preserve.

## Main workflow

1. Register and read the disclosure. Guided onboarding asks about frequency, last payday, variable pay, conservative income and today's balance, one question per screen.
2. Review the suggested buffer (10% of conservative pay, rounded down to cents). It is editable, not personalised financial advice.
3. Add recurring essentials individually or use the common-student-expenses template. Template amounts are blank: review real amounts and due dates. If you have no essential bills, explicitly confirm this choice. Skipping the step keeps guidance incomplete.
4. Review the suggested next payday. Weekends and available holiday data shift the suggestion to the next business day; confirm or edit the date for your employer. Holiday data can be missing, stale or include another state's holidays. The app does not claim a verified payroll calendar.
5. Inspect Safe to Spend, the counted/excluded breakdown, and Healthy / Tight / Shortfall / Setup incomplete status. Balance snapshots warn after three Sydney calendar days; legacy snapshots have an unknown age until explicitly updated. Importing transactions does not mark a balance fresh.
6. Near payday (two days before, or overdue), the dashboard offers a check-in. After pay actually arrives, enter actual income, the reconciled balance including that pay, and a confirmed next payday. Existing recurring bills carry into the new window. The API accepts receipt dates no earlier than three days before the old payday, rejects duplicate receipts, and uses a plan revision to prevent stale-tab overwrites.
7. For a purchase today, preview the remaining balance, daily allowance and shortfall. Log it once and choose whether to deduct it. A future-date check previews the rest of the current cycle.
8. Add a sentence such as “I earned $647.84 from Wharf Bistro yesterday and paid $14.65 for lunch today.” Review the two ledger entries, edit their amounts or types and confirm. Text receipts and payslips offer editable fields. An unpaid bill can become a one-time protected cost. For CSV statements, map the columns, refresh the preview and confirm valid rows.
9. In **Financial Sources**, compare your entered balance with a fictional scenario. Accept the sample only if you want to replace the entered amount. A server-configured Hooli test account adds an optional sandbox comparison. [Sandbox setup](docs/basiq-sandbox.md)
10. In **Settings → Plan history**, inspect changes to balance, buffer, pay dates and protected expenses. **Data & Privacy** offers account export and deletion. The history starts when the history migration is installed.

Onboarding saves the plan and bills in one database transaction. Retrying it cannot duplicate bills. Run the included additive migrations and regenerate Prisma Client after updating an existing checkout. No seed/reset is needed.

For a deterministic check: balance **684.37**, buffer **87.29**, payday **14 days away**, weekly rent **278.65** starting tomorrow. Two rent payments are protected, leaving **39.78**. Lower the balance to **10.01** and the shortfall is **634.58**.

## Tests and CI

The test suite exercises the finance engine, authenticated APIs, React screens and browser journeys. Local browser checks use Microsoft Edge (Chromium) with a separate PostgreSQL database. GitHub Actions uses bundled Chromium.

Local verification on 8 December 2026 passed 167 backend tests, 43 frontend tests and all 16 Playwright runs (eight journeys at desktop and mobile sizes). The production frontend also built successfully.

| Use case to try | Expected outcome |
| --- | --- |
| A student enters a balance of $684.37, a buffer of $87.29 and weekly rent of $278.65 starting tomorrow. Payday is 14 days away. | Two rent payments are counted. Safe to Spend is $39.78. |
| The student checks a $45.00 purchase. | The preview shows a $5.22 shortfall. The ledger and balance stay the same until the user logs a purchase. |
| A casual worker earns $612.37 after estimating $784.65 and checks in with a reconciled balance of $903.28. | The next estimate falls to $612.37. The balance stays $903.28. Recurring bills roll forward. |
| A worker imports the same bank statement twice or remaps the amount column. | Review refreshed values before confirming. Duplicate rows are identified and saved only once. |
| A user edits the buffer while using an older balance snapshot. | The update changes the allowance and appears in history. The original balance date is preserved until the user checks it again. |

```sh
npm test
npm run build
```

Vitest covers calculation edge cases, recurrence, Sydney midnight/DST, fractional-cent validation, auth, ownership, CSV validation, CORS, onboarding retries, stale-tab check-ins and UI behavior. A deterministic generated-property test exercises 1,000 cases for cent conservation, monotonic costs/buffer, duplicate obligations and daily rounding; it is not an exhaustive proof or a coverage percentage.

Playwright runs the real registration → saved payday → recurring bill → reload → pause → shortfall flow on desktop and mobile Chromium, with real PostgreSQL persistence and two-account isolation checks. It does not mock financial-state responses.

The other browser journeys cover guided onboarding, variable-income check-in, a plan with no essential bills, purchase preview and logging, CSV remapping and duplicate detection, reviewed sentence and bill entry, balance reconciliation, and settings history with export and per-user isolation.

Use a **separate disposable database**. Migrate it before running:

```powershell
docker exec budgetbrain-main-postgres-1 createdb -U budgetbrain budgetbrain_e2e
$env:DATABASE_URL = 'postgresql://budgetbrain:budgetbrain@localhost:5432/budgetbrain_e2e'
npm.cmd --prefix server run db:deploy
$env:E2E_DATABASE_URL = $env:DATABASE_URL
Set-Location client
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

Use your actual PostgreSQL container name from `docker ps`. In Bash, set the same variables with `export`. Tests start their own API on 5001 and frontend on 4173 and remove only accounts they create. They refuse to run without `E2E_DATABASE_URL` and never reuse running development servers.

Reports/screenshots are written to `client/playwright-report` and `client/test-results`; failure traces can contain test tokens, so keep these artifacts private and short-lived. CI uses an ephemeral PostgreSQL service and retains artifacts for seven days.

[The GitHub Actions workflow](.github/workflows/ci.yml) runs tests, build and browser checks on pushes and pull requests. A checked-in workflow is not evidence of a successful remote run: inspect the Actions tab after pushing. Require the `verify` job in branch protection.

## Architecture

| Layer | Responsibility |
| --- | --- |
| React / Vite | Entry forms, responsive dashboard, accessible controls, server-result display |
| Express routes and Zod | Authentication, ownership checks, validation, bounded uploads |
| scheduleService | Date-only recurrence and Sydney calendar boundaries |
| financialStateService | Current-user inputs, occurrence projection, exclusions, readiness |
| safeToSpendService / money | Deterministic integer-cent calculation |
| purchaseAssessmentService | Purchase decision against that same state |
| Prisma / PostgreSQL | Exact decimal storage and user-owned records |
| Optional AI providers | Reviewed entry extraction and narration, never the calculation authority |

The finance provider mounts after authentication and unmounts on logout. Main navigation focuses on the payday flow; older YNAB, Mini Guard and analytics code remains in the repository without being promoted as a live feature.

## Render deployment: configuration handoff

Prepared, **not deployed**. [render.yaml](render.yaml) describes a static frontend, Node API and PostgreSQL database in Singapore. It defaults to free demo plans and checks-passing deploys. Review Render's resource summary before applying it, especially if you already have resources with these names.

1. Push the reviewed branch to GitHub and check that CI passes.
2. In Render choose **New → Blueprint**, connect this repository, select that branch and `render.yaml`.
3. Review the proposed frontend/API hostnames. Enter the URL settings below using the **actual** hostnames, including any suffix Render assigns.
4. Confirm plans and create the resources yourself. No account credentials belong in the repository or chat.
5. If hostnames differ after creation, correct both services' environment values and redeploy. Frontend variables are compiled at build time.

| Service | Setting | Value to configure |
| --- | --- | --- |
| API | CLIENT_URL | https://YOUR-FRONTEND.onrender.com — origin only, no trailing slash |
| API | SERVER_URL | https://YOUR-API.onrender.com |
| Frontend | VITE_API_URL | https://YOUR-API.onrender.com — **no /api suffix** |
| API | DATABASE_URL | Blueprint injects the internal PostgreSQL connection |
| API | JWT_SECRET | Blueprint generates a unique secret |
| API | AI_FEATURES_ENABLED / GEMINI_OCR_ENABLED | false initially |

No Groq, Gemini or Basiq key is required for the manual calculation flow. If you deliberately enable optional AI later, configure its keys only on the API service, review data handling, then change the relevant flags. Never put secrets in a `VITE_*` variable.

The frontend uses an SPA rewrite to `/index.html`. The API health check is `/health` and checks database connectivity. Migrations run before API startup for this single-instance demo. For a paid/multi-instance setup, move migrations to a dedicated pre-deploy step and establish backups.

After deployment, verify: API health; registration/login; saved payday; protected bill creation and pause; refresh persistence; mobile layout; second-account isolation; a direct refresh on `/protected-essentials`. Do not run destructive tests against your live database.

**Free-plan limitation:** Render's free API can sleep and free PostgreSQL is time-limited. This configuration is for a short-lived demo, not durable storage for real financial data. Choose a suitable paid database and backup policy before a sustained user trial. See [Render free-service limits](https://render.com/docs/free) and [Blueprint settings](https://render.com/docs/blueprint-spec).

## Security status and remaining work

Implemented controls include password hashing, short-lived JWTs, login/API rate limiting, per-user record ownership, account-change validation, exact-cent entry validation, CSV size/type/filename checks, secret exclusions and restricted production CORS.

This is not a security certification. Before handling real financial data:

- The December verification found zero known advisories in the client production lockfile. The server production audit reported five high findings across Prisma configuration dependencies, Prisma and Vite after compatible patches. Review upstream upgrades and test the migration tooling before a public launch. Recheck both production and development dependency trees when releasing.
- Review token storage (currently browser localStorage), session revocation, password recovery, distributed rate limiting and production monitoring.
- Make AI/privacy preferences durable and enforce them consistently; some legacy settings currently exist only in runtime memory.
- Resolve debt due dates: legacy debt minimum payments use an explicitly disclosed payday estimate.
- Finish any full integer-storage/API migration with a tested data migration; don't claim the whole codebase is cents-only.
- Have deployment privacy/terms and operational practices reviewed before a real-user launch.

The Render blueprint is prepared for an operator to deploy. A public deployment and participant feedback are still pending.

The dashboard prompts for a check-in near payday. Edit history records changes after migration, including check-ins. Because the history is change-based, a field with the same value across two cycles has no separate change entry. Onboarding duration still needs measurement with participants.

## Basiq sandbox and user validation

The optional adapter reads one pre-consented Hooli AUD test account for one authorized BudgetBrain user. The operator configures the account and credentials server-side. Provider fixtures cover account restrictions, freshness and failures. Verification against a Basiq developer account requires sandbox credentials. [Sandbox setup](docs/basiq-sandbox.md)

For a two-week pilot, recruit five consenting participants on casual or weekly pay. Start with fictional data. Ask each to set up a plan, explain the number back, change a bill, handle a late payday and recover from a shortfall. Record anonymised task success, calculation mismatches, stale-balance mistakes, confusion and severity. Check in on days 3, 7 and 14; offer deletion/export, avoid collecting bank credentials, and never present the estimate as advice. Publish actual findings, not invented testimonials or usage statistics.

## Demo media

![Current payday dashboard with fictional test data](docs/screenshots/payday-plan-desktop.png)

[Mobile screenshot](docs/screenshots/payday-plan-mobile.png) · [Short automated demo recording (WebM)](docs/payday-demo.webm)

[Guided onboarding on mobile](docs/screenshots/onboarding-mobile.png) · [Payday check-in on desktop](docs/screenshots/payday-checkin-desktop.png)

These captures come from the passing real-database browser test, using a disposable fictional account. The recording shows setup, recurrence, pause/resume and shortfall; it is an automated walkthrough, not a user-study recording. Older screenshots under `docs/screenshots` are historical and do not represent this focused flow.

To refresh media locally, set `RECORD_DEMO=1` when running Playwright. Screenshots and videos appear under `client/test-results`; inspect them before copying into public documentation. Do not publish traces or real-user recordings.
