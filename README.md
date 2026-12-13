# BudgetBrain

[Open BudgetBrain](https://budgetbrain-robin.vercel.app/) to see what you can spend today and whether you’ll have enough left on payday. A new browser opens an editable [fictional sample](client/src/local/state.js). Sample edits disappear when you leave the sample or reload.

**Try losing a shift.** The sample has $540 in cash, $180 in confirmed pay and $440 in essentials. That leaves **$280 Safe to Spend**. Subtract a $40 subscription and five days of $30 extras and the payday forecast is **$90**. Choose **What if I lose this shift?** and it falls to **−$90**. Reducing extras to $12 a day closes the gap with no buffer. Dashboard previews leave saved records unchanged.

## Start your own budget

1. Choose **My budget**, enter and repeat a passphrase of 12–256 characters, then choose **Create my budget**. A name is optional. No email or bank login is required.
2. In **Payday Setup**, enter the current balance, next payday and expected pay. Add unpaid bills in **Protected Essentials**. Use **Planner** for shifts, including shorter hours, cancellation and restoration. Avoid counting the same pay twice.
3. Open **Settings → Budget & backup → Download encrypted backup**. Keep a recent copy outside the browser and save the passphrase separately. **A forgotten passphrase cannot be recovered or reset.**

The [app](client/src/local/BrowserWorkspace.jsx) keeps one [encrypted personal budget](client/src/local/vault.js) per browser profile on this site. It locks on reload or after 15 minutes of inactivity. Use **Lock budget** when you step away. There is no automatic sync or cloud copy. Clearing site data or ending a private browsing session can erase the budget.

**To restore**, use a browser profile without a personal budget. Choose **My budget → Restore encrypted backup**, select the file and enter its original passphrase. Changing your passphrase leaves older backups unchanged.

## Explore your plan

- **Safe to Spend** uses the [lowest projected balance](server/services/forecast.js) before payday. It reserves overdue and upcoming essentials, counts confirmed income when due and puts bills before same-day deposits. Mark a bill paid once it clears to replace the reserve with the actual expense.
- **Will I make it to payday?** also includes optional costs and [estimated extras](server/services/pace.js) from up to 42 complete days of flexible spending. With little history, enter a daily amount. Inspect the [daily lows](server/services/runway.js), try a purchase or pause optional costs. The dashboard also summarises recorded monthly activity.
- **AI coach** answers short English questions such as “What bills are due?” and “Can I afford $125?” An [on-device classifier](client/demo/intent.js) selects a [calculation](client/src/local/answers.js). Questions stay in the browser. Unfamiliar phrasing can be misread, so check the figures.
- **Goals & limits** compares this month’s posted expenses with category limits. Update savings and debt balances manually. Editing a target leaves your balance and spending limit unchanged. Schedule repayments in Protected Essentials.
- **Settings → Notifications** controls in-app alerts for upcoming bills, payday, low funds, shortfalls and stale data. Alerts refresh after edits and when a new day starts in your selected time zone, or when you return. There are no push notifications. Changing currency only updates display labels.

## Bring in records

- **Transactions** supports manual entry, search, corrections and [CSV import](server/services/csv.js). Include `date,description,amount,type`, dates in `YYYY-MM-DD` format and types `income`, `expense` or `saving`. Each file accepts up to 500 data rows and 256 KiB. Reimports skip matching rows. Use a stable `transaction_id` where available and review overlapping statements.
- **Smart Add** previews a short sentence, pasted text or a UTF-8 text file up to 128 KiB. In the [browser version](client/src/local/documents.js), images and PDFs require manual entry. Check the amount, date and direction before confirming. Pending previews expire after 24 hours.

The public app processes records locally. Fictional bank scenarios are available in the sample. Check estimates against your bank records. BudgetBrain cannot verify that a payment cleared or move money.

## Build the public app

Run these commands from the repository root with Node.js 24 and npm.

```sh
npm ci
npm --prefix client ci
npm run build:preview
npm --prefix client run preview -- --outDir dist-preview --port 5181
```

Open [the local preview](http://localhost:5181/). [Vercel](vercel.json) serves `client/dist-preview`. The original [payday simulator](https://budgetbrain-robin.vercel.app/try/) and [phone example](https://budgetbrain-robin.vercel.app/try/#phone) remain separate fictional exercises. Only the phone example supports [optional AI Gateway text](api/explain.js). It is off by default. Enabling `VITE_DEMO_GATEWAY_ENABLED=true` at build time and runtime uses fixed scenario and question IDs. Typed questions and amounts stay on the device.

## Run the separate PostgreSQL app

This build stores signed-in accounts and records in PostgreSQL through an Express API. Encrypted browser backups work only in the device app.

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

For the **local server demo**, sign in as `demo@budgetbrain.local` with `DemoPassword123!`. The optional [seed](server/prisma/seed.js) resets that account and its sample records. Only run it on a disposable development or test database. Register a new account for an empty plan. Personal plans remain separate from demo scenarios. Personal entries added during a demo remain in the ledger after disconnecting.

On the server, Smart Add extracts text from the first three PDF pages and can use OCR for images or the first scanned page. Preview fields expire after 24 hours. Settings supports record export, clearing data and account deletion. Existing installations need `npm run db:deploy` for shift cancellation. Existing shifts remain active.

### Optional server services

Configure secrets only on the server. See the [environment template](server/.env.example).

| Feature | Configuration and scope |
| --- | --- |
| Bank sync | Follow the [Basiq sandbox guide](docs/BANK_SYNC.md). Requires a verified email, AUD, provider consent and `BASIQ_API_KEY`. Sync is manual for one selected account. |
| Verification and password reset | Set `RESEND_API_KEY`, a verified sender address in `MAIL_FROM` and the correct frontend origin in `CLIENT_URL`. Verification links expire in 24 hours and reset links in 30 minutes. |
| AI explanations | Set `GROQ_API_KEY` and a supported `GROQ_MODEL`. Users must opt in before requests. Daily and monthly quotas apply. Budget calculations work independently. |
| Feature flags | Set `AI_FEATURES_ENABLED`, `UPLOADS_ENABLED` or `OCR_ENABLED` to `false` to disable a feature. OCR is local. Text extraction from text files and PDFs can work with OCR disabled. |
| Monitoring | Optional `SENTRY_DSN` and `LOG_LEVEL`. Review the operator’s privacy and retention policies before enabling monitoring. |

## Verify changes

Run `npm test` for server, client and simulator tests. For the full checks, use an empty disposable database and leave provider keys empty. The browser tests create synthetic accounts. The following commands assume Bash, installed OCR tools and ports 5000, 5173 and 5181 available.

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

## Release the PostgreSQL app

Deploy the frontend from `client` with `npm ci && npm run build`, output directory `dist` and `VITE_API_URL` set to the API origin without `/api`. Enable SPA fallback for direct links. Set the API’s `CLIENT_URL` to the exact frontend origin.

[Render](render.yaml) and [Railway](server/railway.toml) use `server` as the service root. Back up the database and test migrations in staging. The container builds without database credentials. Run `npm run db:deploy` once per release before starting the new version, via the configured pre-deploy step or a separate release job. Never seed production. Check `/health`, sign-in, a test plan and the displayed balances after rollout.

## Server project guides

[Walkthrough](docs/USER_FLOW.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_DESIGN.md) · [Request flows](docs/SSD.md) · [Screens](docs/MOCKUPS.md)
