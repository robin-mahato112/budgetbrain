# Bank connections

BudgetBrain works with manual entries and CSV files without any provider credentials. **Connect Bank** also offers five fictional scenarios and an optional read-only connector to Basiq in Australia. A user can have one linked account at a time. Disconnect the demo before starting Basiq, or disconnect Basiq before starting the demo.

## Demo bank

Freedom, Watch, Recovery, Student Worker and Renter use fictional balances, explicitly categorised transactions and sample commitments. The demo regenerates dates in the user’s time zone. Sync replaces only the signed-in user’s demo rows in one database transaction. Disconnect removes those rows and returns to the personal plan.

## Configure the Basiq sandbox

1. Apply the PostgreSQL migrations. Configure account verification mail and use a verified BudgetBrain account with AUD as the selected currency.
2. In a dedicated [Basiq sandbox application](https://api.basiq.io/docs/quickstart-api), configure the [consent policy](https://api.basiq.io/docs/consent) for account and transaction data. Set the [consent redirect URL](https://api.basiq.io/docs/basiq-customise-ui) to the frontend’s `/connect-bank` route and use an approved HTTPS origin. Keep callback query parameters out of hosting and analytics logs.
3. Configure `BASIQ_API_KEY` on the API server using the key as issued. Restart the server. Leave it empty to keep linking disabled. Keep it out of Git, Vite and client-side settings. Keep the same Basiq application available for disconnecting existing links.
4. In **Connect Bank**, select **Continue to Basiq**. BudgetBrain sends the verified email to create the provider profile. Complete consent on the provider page using its sandbox fixtures. On return, select **Find accounts**, choose an eligible AUD savings or transaction account and select **Sync bank**. If the provider is still processing the connection, retry **Find accounts** after it finishes.
5. Confirm the provider timestamp and balance against the sandbox fixture. Sync again to check for zero duplicate rows. Use **Manage consent** for provider controls and **Disconnect Basiq** for removal from BudgetBrain and the dedicated provider profile.

The application obtains an [API v3 server token](https://api.basiq.io/reference/posttoken) and issues a separate [user-bound client token](https://api.basiq.io/docs/consent-actions) for the hosted UI. The API uses the authenticated BudgetBrain user and its saved provider mapping. Callback query parameters confer no permissions. The database stores opaque profile and account IDs, the latest balance and time, and imported transactions. The application does not store bank login details, raw account numbers or provider tokens in the database.

## Data handling

- **Balance.** Manual sync reads the latest [account snapshot](https://api.basiq.io/reference/getaccounts) available from Basiq. A sync does not force a fresh bank refresh. The app caps available funds at the booked balance to avoid counting extra credit. Check the displayed time before acting on it.
- **Transactions.** Each sync requests a [filtered](https://api.basiq.io/reference/collections-filters) rolling 90-day window of [posted transactions](https://api.basiq.io/reference/gettransactions). The connector skips pending and zero-value rows, pages results and rejects incomplete or mismatched batches before writing. It limits one request to 20 pages of at most 500 rows. A user-scoped database key prevents duplicate imports of the same provider transaction. Previously synced history stays until removal. Avoid uploading the same entries through other paths, which lack matching provider IDs.
- **Removal.** Disconnect [deletes the Basiq user and its connections](https://api.basiq.io/reference/deleteuser) and removes the corresponding local balance and imported rows. A provider error leaves the link in place for retry. Clearing financial data and deleting an account also invoke disconnect. Revoking consent outside the app does not by itself delete the local history. Use **Disconnect Basiq** to remove it.

## Verification and launch limits

The checked-in tests use synthetic provider responses. Run the two Vitest suites and the PostgreSQL integration tests from the main setup guide. The bank integration test exercises the actual API, concurrent imports, isolation, balance reconciliation and disconnect against a disposable PostgreSQL database.

Before connecting real institutions, confirm provider approval, perform an end-to-end sandbox consent and revocation test, and review the product’s privacy, retention and data-sharing arrangements. Automatic refresh, provider event processing and automatic cleanup following out-of-app revocation are outside this manual connector. Avoid enabling live banking until those operational requirements are covered.
