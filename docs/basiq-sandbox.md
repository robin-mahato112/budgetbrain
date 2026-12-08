# Compare a fictional balance

In **Financial Sources**, load a sample scenario, then choose **Compare sample balance**. Review the amount you entered, the sample balance and the difference. **Keep my plan** dismisses the comparison. **Use … in my plan** replaces your entered balance and refreshes Safe to Spend. The saved balance retains the source observation time. A new comparison is required if either the plan or source changes.

## Optional Basiq developer sandbox

The default sample workflow runs locally. To demonstrate a provider-backed balance, configure one pre-consented Basiq Hooli test account for one BudgetBrain user. Basiq offers free initial sandbox testing with up to 500 connections. [Basiq sandbox access and limits](https://api.basiq.io/reference/testing)

1. In a Basiq developer project, create a **sandbox** API key. Create a test user and follow Basiq's consent process with its Hooli test institution, `AU00000`. Choose an available AUD transaction or savings account. Record the Basiq user and account IDs. [Quickstart](https://api.basiq.io/docs/quickstart-api) · [Hooli testing guide](https://api.basiq.io/reference/testing)
2. Register the intended BudgetBrain test user. Obtain its local UUID from the authenticated `GET /api/auth/me` response.
3. Set the following variables on the API service and restart it.

| Server environment variable | Value |
| --- | --- |
| `BASIQ_SANDBOX_ENABLED` | `true` |
| `BASIQ_SANDBOX_API_KEY` | Basiq sandbox key, stored as a secret |
| `BASIQ_SANDBOX_OWNER_ID` | BudgetBrain user UUID |
| `BASIQ_SANDBOX_USER_ID` | Basiq test user ID |
| `BASIQ_SANDBOX_ACCOUNT_ID` | Hooli AUD deposit account ID |

4. Sign in as that user, open **Financial Sources**, select **Basiq Hooli sandbox** and choose **Compare sandbox balance**. The API authenticates server-side, requests the configured account and validates its institution, status, currency and account type. Each comparison uses the lower of the reported available funds and account balance so an overdraft facility cannot inflate the plan. [Basiq account reference](https://api.basiq.io/reference/getaccount)
5. Compare and confirm while the provider observation is less than 72 hours old. If the snapshot has aged out, refresh the account in the Basiq test project. If the plan or source changes after preview, review a fresh comparison before confirming.

To disable the remote source, set `BASIQ_SANDBOX_ENABLED=false` and restart the API. The integration reads one test-account balance on demand. Consent and account management take place in the Basiq test project.
