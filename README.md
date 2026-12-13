# BudgetBrain

BudgetBrain estimates how much you can spend before payday. Enter a current balance, a pay schedule and upcoming bills, then check a purchase against the dates money is due. The app works with manual records and fictional bank scenarios without external service credentials.

## [Will I make it to payday? Try the demo](https://budgetbrain-robin.vercel.app/)

The sample starts with $540, a confirmed $180 shift, $360 rent, $80 utilities, a $40 subscription and five days of $30 extras. The projected balance is $540 + $180 − $360 − $80 − $40 − 5 × $30 = $90. Cancel the shift and it becomes −$90. The first $60 gap occurs when utilities are due. The day's $30 extras make the gap $90.

- Try **Cancel shift**, then **Try $12/day**. With $60 left after scheduled costs, $60 ÷ 5 leaves $12 a day and no buffer. Alternatively, pause the $40 subscription and try $20 a day.
- Change the hours, rate, payment date, payday, bills or purchase price. Inspect a chart point or open the daily breakdown. **Undo** reverses a change. **Reset** restores the fictional plan.
- Ask “What if I work 3 hours?” or “Can I afford a $125 phone?” The [on-device model](client/demo/intent.js) classifies short English questions. The [coach](client/demo/coach.js) previews one change at a time using the same [calculation](server/services/runway.js) as the signed-in app. You choose whether to apply it. The classifier can misunderstand unusual wording.
- The [original phone example](https://budgetbrain-robin.vercel.app/#phone) checks a $650 phone against $900 in cash and $300 in rent due tomorrow. It uses the [purchase check](server/services/purchase.js) and accepts whole-dollar amounts.

The public demo runs on fictional data in memory, uses Sydney calendar dates and has no sign-in or bank connection. Typed questions and amounts stay in the browser. It cannot authorise, block or change any payment. To build this standalone Vercel deployment from the repository root, run `npm ci`, `npm --prefix client ci` and `npm run build:preview`.

Optional cloud generation for the phone example is off by default. To add optional text suggestions, first verify access to Vercel AI Gateway and the configured model, then set `VITE_DEMO_GATEWAY_ENABLED=true` at build time and runtime. The [demo function](api/explain.js) can send a fixed scenario code and question ID as an English prompt to NVIDIA Nemotron through Vercel AI Gateway using deployment OIDC. It caches explanations by scenario and question. Typed text and amounts stay on the device. Set `AI_FEATURES_ENABLED=false` to disable the cloud function. The local answers work independently.

The separate signed-in app uses PostgreSQL and optional Groq explanations. A signed-in user who enables AI can ask for an explanation of a purchase. The server rechecks the calculation and sends the price and summary figures without the description or merchant.

## How the estimate works

1. Start from a dated balance and reconcile posted activity since that snapshot.
2. Follow the cash balance in date order up to the day before payday. Reserve unpaid essentials, including overdue items. Count confirmed incoming payments only when they are due. On the same day, reserve costs first.
3. Use the lowest projected balance as the spending limit. If it falls below zero, show the shortfall and when it starts. Divide the available cents by the actual days remaining and round down for the daily estimate.

For example, a $900 balance and $300 in upcoming rent leave $600. Marking rent paid reduces the balance to $600 and releases the $300 reserve. The estimate stays at $600. Saving the payday schedule does not post a deposit.

The [forecast engine](server/services/forecast.js) uses the account’s time zone. Dashboard, Mini Guard, the purchase checker and optional AI explanations share [one set of calculations](server/services/insights.js). The planner also includes optional expenses and shows estimated income separately over 7, 14 and 30 days. Estimates rely on the records you enter. Check them against your bank before making a decision.

### Payday scenarios and in-app alerts

Safe to Spend protects unpaid essentials. Its daily split divides that amount by the remaining days. The dashboard scenario also includes optional bills and daily extras. It charges the purchase now, reserves bills before same-day deposits, and deducts daily extras last. The limit for a purchase holds daily spending fixed. The flat daily limit holds the purchase fixed and checks every day, including lows before incoming payments. No payday deposit is counted early.

[Spending estimates](server/services/pace.js) use up to 42 complete days of recorded flexible expenses. A weekday pattern is used only when it reduces mean absolute error on the last seven days by over 5% compared with the mean. With too little history, only scheduled costs are used until you enter a daily amount. Missing transactions can lower the estimate because days without recorded expenses count as zero within the observed period.

A dashboard scenario never posts a transaction. To save a real schedule change, edit the paid hours or cancel and restore shifts in Planner. Enter the hourly amount you expect to receive if you want to plan with take-home pay. No tax is calculated. Only confirmed shifts paid before payday count. The planner keeps cancelled shifts for restoration and blocks marking them received while cancelled.

Shortfalls and conditional shift warnings appear in the app according to the alert settings. They refresh after changes and when the account day advances while online. There are no background push notifications. Existing installations need `npm run db:deploy` to add the shift status field. Existing shifts remain active.

## Run locally

Use Node.js 24, npm and PostgreSQL 17. Docker Compose can start just the database. For local document extraction, install Poppler utilities and Tesseract with English language data. The [API image](server/Dockerfile) includes both.

```sh
npm ci
npm --prefix server ci
npm --prefix client ci
docker compose up -d --wait postgres
cp server/.env.example server/.env
node -p "require('node:crypto').randomBytes(48).toString('hex')"
```

In the new `server/.env`, set `JWT_SECRET` to the generated string. For the local Compose database set `DATABASE_URL=postgresql://budgetbrain:budgetbrain@127.0.0.1:5432/budgetbrain`. Keep the default `CLIENT_URL=http://localhost:5173`. Use a separate database and unique keys for each deployment.

```sh
npm run db:deploy
npm run db:seed
npm run server:dev
```

In a second terminal run `npm run client:dev`. Open [BudgetBrain](http://localhost:5173) and check [API health](http://localhost:5000/health). Vite forwards local API requests to port 5000.

**Local demo** — sign in as `demo@budgetbrain.local` with `DemoPassword123!`. The optional [seed](server/prisma/seed.js) resets that account and its sample records. Only run it on a disposable development or test database. Register a new account for an empty plan. Personal plans remain separate from demo scenarios. Personal entries added during a demo remain in the ledger after disconnecting.

## Using your data

- **Payday Setup and Planner** support recurring pay, one-off income and shifts. A due deposit can be marked received. Avoid entering wages twice if a shift is part of a scheduled pay amount.
- **Protected Essentials** tracks unpaid obligations. Use **Mark paid** to post a payment and advance a recurring due date. Reconcile your current balance if a bank statement already includes the payment.
- **Transactions** supports search, correction, categories, deletion and CSV import. Use `date,description,amount,type` headers, ISO dates and types `income`, `expense` or `saving`. Include a stable `transaction_id` when available. Each import accepts up to 500 rows and 256 KiB. Repeating the same file skips prior imports. Review overlapping sources and identical purchases without IDs.
- **Smart Add** accepts text, PNG, JPEG and PDF. Check the total, direction and date in the editable preview. Text extraction covers the first three PDF pages. Scanned PDF recognition covers the first page. The server retains preview fields for up to 24 hours and discards the file bytes. Unreadable fields require manual review.
- **Settings** stores payday defaults, currency, time zone and in-app reminders. Currency changes formatting without converting balances. You can export your data, clear financial records, pending previews or chats, and delete your account.
- **Existing installations** retain their ledger. Review historical duplicate imports and wrongly signed entries, correct them in Transactions, then set the balance and next payday. The migration makes no guesses about past payments.

## Optional services

Configure secrets only on the server. See the [environment template](server/.env.example).

| Feature | Configuration and scope |
| --- | --- |
| Bank sync | Follow the [Basiq sandbox guide](docs/BANK_SYNC.md). Requires a verified email, AUD, provider consent and `BASIQ_API_KEY`. Sync is manual for one selected account. |
| Verification and password reset | Set `RESEND_API_KEY`, a verified sender address in `MAIL_FROM` and the correct frontend origin in `CLIENT_URL`. Verification links expire in 24 hours and reset links in 30 minutes. |
| AI explanations | Set `GROQ_API_KEY` and a supported `GROQ_MODEL`. Users must opt in before requests. Daily and monthly quotas apply. Budget calculations work independently. |
| Feature flags | Set `AI_FEATURES_ENABLED`, `UPLOADS_ENABLED` or `OCR_ENABLED` to `false` to disable a feature. OCR is local. Text extraction from text files and PDFs can work with OCR disabled. |
| Monitoring | Optional `SENTRY_DSN` and `LOG_LEVEL`. Review the operator’s privacy and retention policies before enabling monitoring. |

## Verify changes

Run `npm test` for the server and client suites. For the full checks, use an empty disposable database and leave provider keys empty. The browser tests create synthetic accounts. The following commands assume Bash, installed OCR tools and ports 5000 and 5173 available.

```sh
export NODE_ENV=test DATABASE_URL=postgresql://localhost/budgetbrain_test
export CLIENT_URL=http://127.0.0.1:5173
export JWT_SECRET="$(node -p "require('node:crypto').randomBytes(48).toString('hex')")"
export RUN_OCR_TESTS=true
(cd client && npx --no-install playwright install --with-deps chromium)
npm run db:deploy
npm run db:seed
npm test
npm run test:integration
NODE_ENV=production npm run build:preview
NODE_ENV=production VITE_API_URL='' npm run build
npm run test:e2e
```

[Continuous integration](.github/workflows/ci.yml) runs the checks on a fresh PostgreSQL service, checks for schema drift and exercises the API container. Integration tests simulate Resend, Basiq and Groq. Verify actual provider configuration in a dedicated sandbox before inviting users.

## Release

Deploy the frontend from `client` with `npm ci && npm run build`, output directory `dist` and `VITE_API_URL` set to the API origin without `/api`. Enable SPA fallback for direct links. Set the API’s `CLIENT_URL` to the exact frontend origin.

[Render](render.yaml) and [Railway](server/railway.toml) use `server` as the service root. Back up the database and test migrations in staging. The container builds without database credentials. Run `npm run db:deploy` once per release before starting the new version, via the configured pre-deploy step or a separate release job. Never seed production. Check `/health`, sign-in, a test plan and the displayed balances after rollout.

## Project guides

[Walkthrough](docs/USER_FLOW.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_DESIGN.md) · [Request flows](docs/SSD.md) · [Screens](docs/MOCKUPS.md)
