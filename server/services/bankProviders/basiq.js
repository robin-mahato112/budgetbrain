import { AppError } from '../../lib/errors.js';

const origin = 'https://au-api.basiq.io';
const apiError = () => new AppError(502, 'BANK_PROVIDER_ERROR', 'Basiq could not complete this request. Check the connection and try again.');
const id = (value) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(value)) throw apiError();
  return value;
};

// Only server-scoped tokens are cached. A new client token is bound to a
// single Basiq user each time that person enters the hosted consent flow.
export function createBasiqClient(apiKey, transport = (...args) => fetch(...args)) {
  let cached;
  let requesting;

  async function send(path, options, allowMissing = false) {
    if (!apiKey) throw new AppError(503, 'BANK_DISABLED', 'Bank linking is unavailable. The server needs a Basiq API key.');
    try {
      const response = await transport(origin + path, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (allowMissing && response.status === 404) return null;
      if (response.status === 401 || response.status === 403) cached = null;
      if (!response.ok) throw apiError();
      return response.status === 204 ? null : await response.json();
    } catch {
      // Provider bodies, transport errors and URLs can include personal data.
      throw apiError();
    }
  }

  async function token(userId) {
    const fields = userId ? { scope: 'CLIENT_ACCESS', userId: id(userId) } : { scope: 'SERVER_ACCESS' };
    const result = await send('/token', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + apiKey,
        'basiq-version': '3.0',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(fields),
    });
    if (!result?.access_token || typeof result.access_token !== 'string') throw apiError();
    return result.access_token;
  }

  async function serverToken() {
    if (cached?.until > Date.now()) return cached.value;
    requesting ??= token().then((value) => {
      cached = { value, until: Date.now() + 20 * 60 * 1000 };
      return value;
    }).finally(() => { requesting = null; });
    return requesting;
  }

  async function request(path, method = 'GET', body) {
    return send(path, {
      method,
      headers: {
        Authorization: 'Bearer ' + await serverToken(),
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }, method === 'DELETE');
  }

  async function list(path, params = {}) {
    const rows = [];
    let page = new URL(origin + path);
    page.search = new URLSearchParams(params);
    const seen = new Set();
    while (page) {
      // A provider cursor must never move a bearer token to another user,
      // resource or host. Fail before any local writes if a page is unsafe.
      if (page.origin !== origin || page.pathname !== path || seen.has(page.href) || seen.size >= 20) throw apiError();
      seen.add(page.href);
      const result = await request(path + page.search);
      if (!Array.isArray(result?.data)) throw apiError();
      rows.push(...result.data);
      const next = result.links?.next;
      if (next && (typeof next !== 'string' || !URL.canParse(next, page))) throw apiError();
      page = next ? new URL(next, page) : null;
    }
    return rows;
  }

  return {
    configured: Boolean(apiKey),
    async createUser(email) {
      const data = await request('/users', 'POST', { email });
      return id(data?.id);
    },
    async consentUrl(userId, manage = false) {
      const url = new URL('https://consent.basiq.io/home');
      url.searchParams.set('token', await token(userId));
      if (manage) url.searchParams.set('action', 'manage');
      return url.href;
    },
    accounts: (userId) => list('/users/' + id(userId) + '/accounts'),
    transactions: (userId, accountId, fromDate) => list('/users/' + id(userId) + '/transactions', {
      filter: "account.id.eq('" + id(accountId) + "'),transaction.status.eq('posted'),transaction.postDate.gteq('" + fromDate + "')",
      limit: '500',
    }),
    deleteUser: (userId) => request('/users/' + id(userId), 'DELETE'),
  };
}
