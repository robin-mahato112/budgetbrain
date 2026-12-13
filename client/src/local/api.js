import { bank } from './bank.js';
import { planning } from './planning.js';
import { targets } from './targets.js';
import { documents } from './documents.js';
import { ledger } from './ledger.js';
import { explainSafe, explainPurchase } from './answers.js';
import { profile, transact } from './session.js';
import { insightsFor } from './state.js';
import { evaluatePurchase } from '../../../server/services/purchase.js';

export function savePrefs(state, changes) {
  const allowed = ['defaultPayday', 'paydayCadence', 'currency', 'timezone', 'weekStart',
    'lowSafeAlert', 'recoveryAlert', 'paydayReminder', 'billDueReminder', 'dataOutdatedReminder'];
  if (!changes || Object.keys(changes).some(key => !allowed.includes(key))) throw new Error('Invalid preference.');
  const next = { ...state.preferences, ...changes };
  if (!['AUD', 'NZD', 'USD'].includes(next.currency)) throw new Error('Choose a supported currency.');
  try { new Intl.DateTimeFormat('en', { timeZone: next.timezone }).format(); }
  catch { throw new Error('Choose a valid time zone.'); }
  state.preferences = next;
  return next;
}

async function dispatch(state, revision, method, path, data, params) {
  const now = new Date();
  if (method === 'PATCH' && path === '/api/auth/preferences') return savePrefs(state, data);
  if (method === 'PATCH' && path === '/api/auth/me') {
    const name = data?.name?.trim();
    if (!name || name.length > 100) throw new Error('Enter a name up to 100 characters long.');
    state.user.name = name;
    return profile(state);
  }
  if (method === 'GET' && path === '/api/auth/me') return profile(state);
  if (method === 'GET' && path === '/api/auth/preferences') return state.preferences;
  if (path.startsWith('/api/demo-bank/') || path === '/api/bank/status') return bank(state, method, path, data, now);
  if (path.startsWith('/api/finance/transactions')) return ledger(state, method, path, data, params, now);
  if (path.startsWith('/api/finance/documents')) return documents(state, method, path, data, params, now);
  if (/^\/api\/finance\/(goals|debts|budgets)(\/|$)/.test(path)) return targets(state, method, path, data, now);
  if (/^\/api\/finance\/(plan|schedules|shifts)(\/|$)/.test(path)) {
    if (state.transactions.some(t => t.source === 'demo_balance')) throw new Error('Disconnect the demo bank before changing your plan.');
    return planning(state, method, path, data, now);
  }
  const insights = insightsFor(state, now);
  const mode = insights.moneyMode;
  switch (method + ' ' + path) {
    case 'GET /api/finance/insights': return insights;
    case 'GET /api/finance/summary': return {
      income: insights.monthlyIncome, expenses: insights.monthlyExpenses, savings: insights.currentSavings, debt: insights.totalDebt,
    };
    case 'POST /api/finance/affordability': {
      const amount = Number(data.amount);
      if (!(amount > 0 && amount <= 100000000 && Math.round(amount * 100) / 100 === amount)) {
        throw new Error('Use a positive purchase amount with up to two decimal places.');
      }
      return { ...evaluatePurchase(insights, data), revision, safeToSpendBefore: mode.guiltFreeSpending, shortfallBefore: mode.recoveryGap };
    }
    case 'POST /api/ai/explain-purchase':
      if (data.revision && data.revision !== revision) throw new Error('Your budget changed. Check the purchase again.');
      return explainPurchase(insights, data.amount);
    case 'POST /api/ai/explain-safe-to-spend': return explainSafe(insights);
    default: throw new Error('This feature is unavailable in a device-only budget.');
  }
}

// Same response shape as the server client. No network fallback, even on errors.
async function request(method, path, body, options = {}) {
  try {
    const write = method !== 'GET' && !path.startsWith('/api/ai/') && path !== '/api/finance/affordability';
    const data = await transact((state, revision) => {
      options.signal?.throwIfAborted();
      return dispatch(state, revision, method, path, body, options.params);
    }, write);
    return { data };
  } catch (error) {
    const message = error.name === 'QuotaExceededError' ? 'Not enough storage. Your change was not saved.' : error.message;
    throw Object.assign(new Error(message), { response: { status: error.statusCode ?? 400, data: { message } } });
  }
}

export default {
  get: (path, options) => request('GET', path, null, options),
  post: (path, body, options) => request('POST', path, body, options),
  patch: (path, body, options) => request('PATCH', path, body, options),
  delete: (path, options) => request('DELETE', path, options?.data, options),
};
