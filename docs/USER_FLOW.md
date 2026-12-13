# Using BudgetBrain

## First sign-in

Register with an email and password, read the [terms and privacy pages](../client/src/pages/Legal.jsx) and acknowledge the budgeting notice. If email delivery is configured, use the verification link to verify your address. You can explore the manual plan or fictional scenarios without a bank account.

## Build a personal plan

1. In **Settings → Payday**, review the time zone, currency, week start and pay defaults.
2. In **Payday Setup**, enter the balance available now, your next payday, pay amount, frequency and confidence. Saving updates the plan. On a manual plan, use **Mark pay received** when a due deposit arrives, provided the current balance does not already include that deposit.
3. Add other income in **Payday Setup**. For shift work, enter paid hours, rate, multiplier and pay date in **Planner**. The shift estimate is before deductions. Avoid scheduling the same wages twice. Only confirmed income due before payday enters the guardrail.
4. In **Protected Essentials**, enter unpaid costs and their due dates. Mark the ones to reserve before payday as essential. Optional costs still appear in the calendar. Use **Mark paid** for a scheduled payment instead of entering it again in the ledger.
5. Review **Dashboard** and **Mini Guard**. Check which items count before payday and use the purchase checker to try a hypothetical amount. In Recovery Mode, review the first shortfall date and the list of unpaid essentials.
6. In **Planner**, inspect upcoming balances, reminders and possible subscriptions. Repeated charges are suggestions. Add a recurring cost yourself after checking it.

## Record actual activity

- **Transactions** supports manual entries and CSV import. Search by merchant, description or category, then edit or remove incorrect personal entries. For synced rows only the category is editable.
- **Smart Add** previews a sentence, receipt, payslip, bill, invoice or screenshot. Check the direction, amount, category and date before confirming. An unpaid bill creates a scheduled cost. A paid bill creates an expense. Unconfirmed previews expire after 24 hours.
- Update the balance when reconciling a statement. Avoid importing the same transactions through multiple sources.

## Try a bank connection

Choose a scenario in **Connect Bank** to see fictional records. The demo hides earlier personal entries and pauses personal plan editing. New personal entries made during a demo remain after disconnect. Disconnect to return to the personal plan.

For a verified account using AUD, a configured [Basiq connection](BANK_SYNC.md) offers hosted consent, account selection and manual sync. Check the sync timestamp. A bank connection supplies a balance while the user still sets the payday and upcoming costs.

## Manage the account

Use **Settings** to change your profile or password, end sessions, choose in-app reminders or enable AI explanations. **Data & Privacy** offers export, separate clearing of financial data, pending uploads and AI history, and account deletion. Review the action before confirming it with your current password. Use the sign-in page to request a password reset when email delivery is configured.
