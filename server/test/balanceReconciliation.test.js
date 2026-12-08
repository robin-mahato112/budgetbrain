import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readBasiqSandbox, hasBasiqSandbox } from '../services/bankProviders/basiqSandboxProvider.js';

const db = vi.hoisted(() => ({
  $transaction: vi.fn(), $queryRaw: vi.fn(),
  user: { findUnique: vi.fn(), update: vi.fn() }, transaction: { findFirst: vi.fn() },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: db }));
const { createApp } = await import('../app.js');
const app = createApp();
const owner = '2cc36f99-daa3-469d-a614-96151ae8df4b';
const other = 'e0d7c8dc-5dc1-4e4b-bd0a-13788f1fe10a';
const endpoint = '/api/demo-bank/reconciliation';
const authorization = id => 'Bearer ' + jwt.sign({ id }, process.env.JWT_SECRET);
const post = (path, id, body) => request(app).post(endpoint + path).set('Authorization', authorization(id)).send(body);
const preview = (id = owner) => post('/preview', id, { source: 'sample' });
const confirm = (revision, id = owner) => post('/confirm', id, { source: 'sample', revision, confirmed: true });
let users;
let samples;

describe('manual and source balance reconciliation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const updatedAt = new Date(Date.now() - 90000);
    users = Object.fromEntries([owner, other].map(id => [id, { id, baseCurrency: 'AUD', currentBalance: 1000.01, balanceUpdatedAt: updatedAt, updatedAt }]));
    samples = Object.fromEntries([owner, other].map(id => [id, { id: 'snapshot-' + id, amount: 940.28, currency: 'AUD', createdAt: updatedAt }]));
    db.$transaction.mockImplementation(fn => fn(db));
    db.user.findUnique.mockImplementation(({ where }) => users[where.id]);
    db.transaction.findFirst.mockImplementation(({ where }) => samples[where.userId]);
    db.user.update.mockImplementation(({ where, data }) => Object.assign(users[where.id], data));
  });

  it('shows both balances and a signed integer-cent difference without altering the plan', async () => {
    const result = await preview();
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ manualCents: 100001, sourceCents: 94028, differenceCents: -5973, revision: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(db.transaction.findFirst.mock.calls[0][0].where).toEqual({ userId: owner, source: 'demo_balance', deletedAt: null });
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it('requires an explicit confirmation, applies a snapshot once, and preserves its true age', async () => {
    const { revision } = (await preview()).body;
    expect((await post('/confirm', owner, { source: 'sample', revision })).status).toBe(400);
    expect((await post('/confirm', owner, { source: 'sample', revision, confirmed: true, amount: 100000 })).status).toBe(400);
    expect((await confirm(revision)).body).toMatchObject({ saved: true, balanceCents: 94028 });
    expect(users[owner]).toMatchObject({ currentBalance: 940.28, balanceUpdatedAt: samples[owner].createdAt });
    expect((await confirm(revision)).status).toBe(409);
    expect(db.user.update).toHaveBeenCalledTimes(1);
  });
  it('rejects a change in manual balance or a replaced snapshot between preview and confirmation', async () => {
    const first = (await preview()).body.revision;
    users[owner].currentBalance = 10.01;
    expect((await confirm(first)).status).toBe(409);
    const second = (await preview()).body.revision;
    samples[owner].id = 'replacement';
    expect((await confirm(second)).status).toBe(409);
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it('binds confirmation to the authenticated plan owner', async () => {
    const { revision } = (await preview()).body;
    expect((await confirm(revision, other)).status).toBe(409);
    expect((await request(app).post(endpoint + '/preview').send({ source: 'sample' })).status).toBe(401);
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it('supports an empty manual balance and a negative source balance', async () => {
    users[owner].currentBalance = null;
    samples[owner].amount = -73.42;
    const result = await preview();
    expect(result.body).toMatchObject({ manualCents: null, differenceCents: null, sourceCents: -7342 });
    expect((await confirm(result.body.revision)).body.balanceCents).toBe(-7342);
  });
  it.each([-73 * 3600000, 120000])('rejects out-of-date or future source observations (%i ms)', async offset => {
    samples[owner].createdAt = new Date(Date.now() + offset);
    expect((await preview()).body.error.code).toBe('SOURCE_TOO_OLD');
  });
  it('rejects missing scenarios, mixed currencies and unconfigured remote sources', async () => {
    samples[owner].currency = 'NZD';
    expect((await preview()).body.error.code).toBe('UNSUPPORTED_SAMPLE');
    samples[owner].currency = 'AUD';
    users[owner].baseCurrency = 'USD';
    expect((await preview()).status).toBe(422);
    delete samples[owner];
    expect((await preview()).status).toBe(404);
    expect((await post('/preview', other, { source: 'basiq-sandbox' })).status).toBe(404);
    expect((await request(app).get(endpoint + '/sources').set('Authorization', authorization(other))).body).toEqual({ basiqSandbox: false });
  });
});

const config = { BASIQ_SANDBOX_ENABLED: true, BASIQ_SANDBOX_OWNER_ID: owner, BASIQ_SANDBOX_API_KEY: 'test-key',
  BASIQ_SANDBOX_USER_ID: 'sandbox-user', BASIQ_SANDBOX_ACCOUNT_ID: 'sandbox-account' };
const account = { type: 'account', id: 'sandbox-account', institution: 'AU00000', status: 'available', currency: 'AUD',
  class: { type: 'transaction' }, availableFunds: '1050.00', balance: '940.28', lastUpdated: '2026-12-07T12:00:00Z' };
const response = data => ({ ok: true, json: async () => data });
const fixtureFetch = row => vi.fn().mockResolvedValueOnce(response({ access_token: 'test-token' })).mockResolvedValueOnce(response(row));
describe('Basiq Hooli sandbox adapter', () => {
  it('requires explicit enablement, complete settings and a matching local user before making any requests', async () => {
    const fetcher = vi.fn();
    expect(hasBasiqSandbox(owner, { ...config, BASIQ_SANDBOX_ENABLED: false })).toBe(false);
    expect(hasBasiqSandbox(owner, { ...config, BASIQ_SANDBOX_ACCOUNT_ID: '' })).toBe(false);
    await expect(readBasiqSandbox(other, config, fetcher)).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('requests the sandbox account only, caps credit-inclusive available funds and keeps source time', async () => {
    const fetcher = fixtureFetch(account);
    const found = await readBasiqSandbox(owner, config, fetcher);
    expect(found).toEqual({ id: 'sandbox-account', cents: 94028, observedAt: new Date(account.lastUpdated) });
    expect(fetcher.mock.calls[0]).toEqual(['https://au-api.basiq.io/token',
      expect.objectContaining({ method: 'POST', redirect: 'error', body: 'scope=SERVER_ACCESS', headers: expect.objectContaining({ Authorization: 'Basic test-key' }) })]);
    const [url, options] = fetcher.mock.calls[1];
    expect(url.origin + url.pathname).toBe('https://au-api.basiq.io/users/sandbox-user/accounts/sandbox-account');
    expect(url.searchParams.get('filter')).toBe("institution.id.eq('AU00000')");
    expect(options.headers.Authorization).toBe('Bearer test-token');
    expect((await readBasiqSandbox(owner, config, fixtureFetch({ ...account, availableFunds: '889.04' }))).cents).toBe(88904);
  });
  it.each([{ institution: 'AU00099' }, { currency: 'USD' }, { class: { type: 'credit-card' } }, { availableFunds: null },
    { balance: '1.005' }, { balance: ['1.25'] }, { id: 'unknown' }, { status: 'closed' }, { lastUpdated: null }])('rejects unsupported provider data (%j)', async changes => {
    await expect(readBasiqSandbox(owner, config, fixtureFetch({ ...account, ...changes }))).rejects.toMatchObject({ code: 'UNSUPPORTED_SANDBOX_ACCOUNT' });
  });
  it('returns a safe actionable error for unavailable consent or provider access', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    await expect(readBasiqSandbox(owner, config, fetcher)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
  });
});
