# Data design

The [Prisma schema](../server/prisma/schema.prisma) defines the PostgreSQL records. [Migrations](../server/prisma/migrations/) preserve existing tables while adding plans, schedules, shifts, bank links, preview storage and account settings.

| Record | Ownership and use |
| --- | --- |
| User | Unique email, password hash, verification status, expiring action-token hashes, session version and JSON preferences. Missing preferences inherit [defaults](../server/services/preferences.js), including AI opt-out. |
| Plan | At most one per user. A manual balance and observation time are independent of the next payday, expected amount, confidence and cadence. A linked balance can supply the observation instead. |
| Schedule | Each row tracks the next income or expense occurrence, amount, category, recurrence, confirmation and essential flags. Monthly recurrences retain the anchor day across short months. |
| Shift | Pay date, paid hours, rate, multiplier and confirmation. The forecast rounds the product to cents. |
| Transaction | Posted activity with direction, amount, merchant, category, date, source and optional import key. A special demo snapshot is hidden from the ledger. |
| BankLink | At most one per user. Holds the provider profile ID, selected account ID, synced balance, currency and timestamp. See [bank handling](BANK_SYNC.md). |
| DocumentPreview | User-owned file metadata, extracted fields, extraction status and expiry. The original upload is excluded from this record. |
| Chat and Message | The user owns each conversation. Messages belong to a conversation. |
| AiUsage | One counter per user, period and UTC period start. Daily and monthly counters track requests and token usage. |
| Budget, SavingsGoal and Debt | Existing user-owned financial records. Insights include goal and debt totals. |

## Write rules

- [Saving a plan](../server/routes/planning.js) updates the snapshot and pay schedule. Settling a scheduled item records the payment on a manual plan. The expected occurrence date guards retries. A recurring item advances and a one-time item is removed. For a synced account the bank supplies the posted movement.
- [CSV imports](../server/services/transactionImportService.js) use a transaction ID when available, otherwise a content fingerprint and occurrence count. The unique pair of user ID and import key prevents duplicate retries while permitting repeated identical purchases in one statement. Separate sources can describe the same purchase, so review overlapping imports.
- A [preview](../server/controllers/documentController.js) expires after 24 hours. Confirmation claims it in the same transaction as the ledger or schedule write. Expired rows are ineligible immediately. The API purges them at startup and hourly.
- [Account controls](../server/controllers/authController.js) allow separate clearing of financial records, pending previews and chat history. Clearing chats preserves quota counters. Account deletion cascades through owned rows. Financial clearing and account deletion first disconnect a linked bank.

The dashboard, mode, alerts, subscription suggestions and forecasts are derived on demand. A posted expense does not automatically create a future obligation.
