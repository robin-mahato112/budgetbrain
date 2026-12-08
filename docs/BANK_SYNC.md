# Financial sources

**Financial Sources** lets a signed-in user load fictional history, compare a bank-style snapshot with their entered balance, or preview a transaction CSV.

## Local sample scenarios

| Scenario | What to try |
| --- | --- |
| Steady fortnight with an irregular utility bill | Review a payroll deposit, rent and an energy adjustment. |
| Reduced shifts with rent approaching | Compare pay from different weeks and inspect the refund. |
| Late payroll and an unexpected repair | Preview an overdrawn balance and inspect the resulting shortfall. |
| Student with mixed shifts and study costs | Review wages, tutoring income and study expenses together. |
| Renter with quarterly water and monthly internet | Distinguish bill evidence from the expenses explicitly protected in the plan. |

Loading a scenario replaces the signed-in user's existing sample history in one database transaction. Entered balances, protected costs and imported transactions stay in place. When the plan has no entered balance the dashboard can use its sample snapshot. When an entered balance exists, choose **Compare sample balance** to see the difference and confirm any replacement. Removing the sample deletes only that user's sample history.

## Basiq Hooli sandbox

A developer can configure one test account for a specified BudgetBrain user. The account balance is read on demand for comparison. Only a confirmed replacement affects the user's entered balance. The setup guide lists prerequisites, server settings, snapshot limits and the complete workflow. [Configure and test balance reconciliation](basiq-sandbox.md)
