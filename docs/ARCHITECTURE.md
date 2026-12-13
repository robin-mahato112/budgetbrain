# BudgetBrain architecture

The React application displays a forecast calculated by the Express API. PostgreSQL stores account data through Prisma. The forecast, purchase checker and Mini Guard work without external accounts.

```mermaid
flowchart TD
    UI["React and Vite"] --> API["Express API"]
    API --> Data["Prisma and PostgreSQL"]
    API --> Engine["Payday forecast"]
    API --> Parser["Local extraction and OCR"]
    API --> Optional["Optional providers"]
    Optional --> Basiq["Basiq bank consent and sync"]
    Optional --> Resend["Resend account emails"]
    Optional --> Groq["Groq explanations and chat"]
```

## Access and refresh

- [ProtectedRoute](../client/src/routes/ProtectedRoute.jsx) mounts a [finance provider](../client/src/context/FinanceContext.jsx) keyed by account ID. It loads insights and recent transactions after sign-in and cancels outstanding refreshes on unmount. A failed refresh clears the displayed figures.
- The [API](../server/app.js) authenticates protected routes, validates inputs and scopes queries to the signed-in user. The [session check](../server/middleware/auth.js) compares the token with the stored session version. The health endpoint performs a database query.
- The [ledger](../server/controllers/ledgerController.js) paginates and searches independently. [Insights](../server/services/insights.js) read a consistent database snapshot and include the history required for balance reconciliation, trends and recurring charges, independent of the displayed page.

## Forecast

The [forecast engine](../server/services/forecast.js) uses integer cents and calendar days in the account time zone.

1. Start with the active balance snapshot. Apply subsequent personal transactions through today, excluding bank rows already reflected in the snapshot.
2. Expand [recurrences](../server/services/calendar.js). Keep overdue unpaid costs due. Count confirmed income and essential expenses strictly before the next payday. On a shared date, reserve expenses first.
3. Find the lowest running balance, including the starting balance. Its positive part is available today. Its negative part, expressed as a positive amount, is the recovery gap. Divide the available cents by the days remaining and round down for the daily limit.
4. The Planner also includes optional expenses. It shows confirmed and estimated balances at 7, 14 and 30 days. A [purchase check](../server/services/financialContextService.js) simulates a deduction without posting a transaction.

A missing balance or next payday leaves the guardrail in setup mode. A missing bill cannot be reserved automatically. The user needs to review the schedule before relying on the result.

## Integrations

- [Smart Add](../server/controllers/documentController.js) parses text locally. [OCR](../server/services/localOcrService.js) uses Poppler and Tesseract on the API host. The user checks an editable preview before any entry or bill is saved.
- [Bank connections](BANK_SYNC.md) support fictional scenarios or a manually synced Basiq account. The [account lock](../server/services/bankLock.js) serialises competing bank changes, plan updates and document confirmations per user.
- [Account mail](../server/services/accountMail.js) sends verification and password reset links through Resend when configured. Planner reminders appear in the app.
- [AI endpoints](../server/controllers/chatController.js) check opt-in and configuration before reserving quota. Explanations use aggregate values from the same calculation as the dashboard. The chat endpoint also sends the submitted text and recent conversation to Groq. Generated text never sets a balance.

See [data design](DATA_DESIGN.md), [request sequences](SSD.md) and [user flows](USER_FLOW.md).
