import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { toCents } from '../../lib/money.js';

const apiOrigin = 'https://au-api.basiq.io';

export function hasBasiqSandbox(userId, config = env) {
  return Boolean(config.BASIQ_SANDBOX_ENABLED && userId === config.BASIQ_SANDBOX_OWNER_ID
    && config.BASIQ_SANDBOX_API_KEY && config.BASIQ_SANDBOX_USER_ID && config.BASIQ_SANDBOX_ACCOUNT_ID);
}

async function readJson(fetcher, url, options) {
  try {
    const response = await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error();
    return await response.json();
  } catch {
    throw new AppError(502, 'SANDBOX_UNAVAILABLE', 'Could not read the Hooli sandbox account. Check sandbox configuration and consent.');
  }
}

const decimalAmount = /^-?\d{1,9}(\.\d{1,2})?$/;
const isAmount = value => typeof value === 'string' && decimalAmount.test(value);

export async function readBasiqSandbox(userId, config = env, fetcher = fetch) {
  if (!hasBasiqSandbox(userId, config)) throw new AppError(404, 'SOURCE_UNAVAILABLE', 'Sandbox source is unavailable.');
  const token = await readJson(fetcher, apiOrigin + '/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + config.BASIQ_SANDBOX_API_KEY, 'basiq-version': '3.0', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'scope=SERVER_ACCESS',
  });
  if (typeof token?.access_token !== 'string' || !token.access_token) {
    throw new AppError(502, 'SANDBOX_UNAVAILABLE', 'Sandbox authentication failed.');
  }
  const accountPath = '/users/' + encodeURIComponent(config.BASIQ_SANDBOX_USER_ID) + '/accounts/' + encodeURIComponent(config.BASIQ_SANDBOX_ACCOUNT_ID);
  const url = new URL(accountPath, apiOrigin);
  url.searchParams.set('filter', "institution.id.eq('AU00000')");
  const account = await readJson(fetcher, url, { headers: { Authorization: 'Bearer ' + token.access_token } });
  if (account?.type !== 'account' || account.id !== config.BASIQ_SANDBOX_ACCOUNT_ID
      || account.institution !== 'AU00000' || account.currency !== 'AUD' || account.status !== 'available'
      || !['transaction', 'savings'].includes(account.class?.type)
      || !isAmount(account.availableFunds) || !isAmount(account.balance)
      || typeof account.lastUpdated !== 'string' || !Number.isFinite(Date.parse(account.lastUpdated))) {
    throw new AppError(422, 'UNSUPPORTED_SANDBOX_ACCOUNT', 'Choose an available AUD transaction or savings account at Hooli in the sandbox.');
  }
  // Available funds can include overdraft credit; cap at the deposit balance.
  const cents = Math.min(toCents(account.availableFunds), toCents(account.balance));
  if (Math.abs(cents) > 10000000000) throw new AppError(422, 'BALANCE_OUT_OF_RANGE', 'The sandbox balance exceeds the plan limit.');
  return { id: account.id, cents, observedAt: new Date(account.lastUpdated) };
}
