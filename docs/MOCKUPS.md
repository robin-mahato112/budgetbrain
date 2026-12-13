# Screen reference

The [screenshots directory](screenshots/) contains **historical mockups and earlier screens**. The current navigation is defined in [AppRoutes](../client/src/routes/AppRoutes.jsx).

| Screen | What to check |
| --- | --- |
| Dashboard | Safe to Spend or Recovery Gap, Money Pressure, calculation details, a purchase check, Smart Add and recent transactions. |
| Mini Guard | Compact web preview using the same figures as the dashboard. |
| Payday Setup | Balance, next pay date, amount, cadence, confidence and other income. |
| Protected Essentials | Scheduled costs, recurrence, due dates and payment actions. |
| Planner | Calendar, 7-, 14- and 30-day balances, shifts, reminders and possible subscriptions. |
| Transactions | CSV import, search, paging, review labels, corrections and deletion. |
| Connect Bank | Sample scenarios or an optional read-only Australian account connection. |
| Settings | Account, security, payday defaults, demo status, privacy, AI consent and notifications. |

## Example states

With a $900 balance, five days to payday, $300 of essential rent due tomorrow and no other scheduled events before payday, the dashboard shows $600 available and a daily limit of $120. Marking the rent paid on a manual plan reduces the balance to $600 and the reserve to $0. The available amount stays at $600.

A simulated $125 purchase leaves $475 available. The original dashboard stays at $600 until the user records a payment. If the starting balance had been $200 instead of $900, the same rent would produce a $100 recovery gap.

See the [browser tests](../client/e2e/payday.spec.js) for runnable examples and mobile layout checks.
