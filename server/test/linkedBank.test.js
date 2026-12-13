import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  $transaction: vi.fn(), $queryRaw: vi.fn(),
  user: { findUnique: vi.fn() },
  bankLink: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  transaction: { findFirst: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: db }));
vi.mock('../config/env.js', () => ({ env: { JWT_SECRET: 'only-for-local-connector-tests', BASIQ_API_KEY: 'test-key' } }));
const { default: router } = await import('../routes/bank.js');
const { createBasiqClient } = await import('../services/bankProviders/basiq.js');
const app = express();
app.use(express.json(), router);
app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ code: err.code, message: err.message }));
const userId = '01c7eef0-94d2-4d29-9011-f2e82104b279';
const auth = { Authorization: 'Bearer ' + jwt.sign({ id: userId }, 'only-for-local-connector-tests') };
const profile = { id: userId, email: 'owner@example.com', emailVerifiedAt: new Date(), sessionVersion: 0 };
const today = new Date().toISOString();
const account = { id: 'choice-A', displayName: 'Main account 12345678', accountNo: '98765432', currency: 'AUD', status: 'available',
  class: { type: 'transaction' }, balance: '900.70', availableFunds: '1999.00', lastUpdated: today };
const posted = { id: 't1', status: 'posted', account: 'choice-A', amount: '-13.30', postDate: today, description: 'Lunch', currency: 'AUD' };
const providerUserId = 'provider-user';
const connected = { userId, providerUserId, accountId: 'choice-A' };
const status = (code) => new Response(null, { status: code });
const http = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', http);
  db.user.findUnique.mockResolvedValue(profile);
  db.$transaction.mockImplementation((fn) => fn(db));
  db.transaction.findFirst.mockResolvedValue(null);
  db.bankLink.findUnique.mockResolvedValue(null);
  db.bankLink.create.mockImplementation(async ({ data }) => data);
  db.bankLink.update.mockImplementation(async ({ data }) => data);
  http.mockImplementation(async (url, opts) => {
    const path = new URL(url).pathname;
    expect(opts.redirect).toBe('error');
    if (path === '/token') {
      expect(opts.headers.Authorization).toBe('Basic test-key');
      expect(opts.headers['basiq-version']).toBe('3.0');
      if (opts.body.get('scope') === 'CLIENT_ACCESS') {
        expect(opts.body.get('userId')).toBe(providerUserId);
        return Response.json({ access_token: 'scoped-token' });
      }
      expect(opts.body.get('scope')).toBe('SERVER_ACCESS');
      return Response.json({ access_token: 'server-token' });
    }
    expect(opts.headers.Authorization).toBe('Bearer server-token');
    if (path === '/users') return Response.json({ id: providerUserId });
    if (path === '/users/provider-user/accounts') {
      return Response.json({ data: [account, { ...account, currency: 'USD' }, { ...account, class: { type: 'credit-card' } }] });
    }
    if (path === '/users/provider-user/transactions') {
      if (new URL(url).searchParams.has('next')) return Response.json({ data: [{ ...posted, id: 't2', amount: '500' }] });
      expect(new URL(url).searchParams.get('filter')).toContain("account.id.eq('choice-A')");
      return Response.json({
        data: [posted, { status: 'pending', id: 'pending' }],
        links: { next: 'https://au-api.basiq.io/users/provider-user/transactions?next=two' },
      });
    }
    return status(404);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Basiq hosted consent and read-only sync', () => {
  it('requires login, verified email and an explicit consent step before contacting the provider', async () => {
    await request(app).get('/status').expect(401);
    await request(app).post('/consent').set(auth).send({ accepted: false }).expect(400);
    db.user.findUnique.mockResolvedValueOnce({ ...profile, emailVerifiedAt: null });
    await request(app).post('/consent').set(auth).send({ accepted: true }).expect(403);
    db.user.findUnique.mockResolvedValueOnce({ ...profile, preferences: { currency: 'USD' } });
    await request(app).post('/consent').set(auth).send({ accepted: true }).expect(409);
    db.transaction.findFirst.mockResolvedValueOnce({ id: 'demo' });
    await request(app).post('/consent').set(auth).send({ accepted: true }).expect(409);
    expect(http).not.toHaveBeenCalled();
    await expect(createBasiqClient('').accounts('id')).rejects.toMatchObject({ code: 'BANK_DISABLED' });
  });

  it('uses a user-bound client token, keeps server credentials private and reuses pending links', async () => {
    const result = await request(app).post('/consent').set(auth).send({ accepted: true }).expect(200);
    expect(result.body).toEqual({ url: 'https://consent.basiq.io/home?token=scoped-token' });
    const [, create] = http.mock.calls.find(([url]) => url.endsWith('/users'));
    expect(JSON.parse(create.body)).toEqual({ email: profile.email });
    expect(db.bankLink.create).toHaveBeenCalledWith({ data: { userId, providerUserId } });
    db.bankLink.findUnique.mockResolvedValue({ userId, providerUserId });
    const again = await request(app).post('/consent').set(auth).send({ accepted: true, manage: true }).expect(200);
    expect(again.body.url).toContain('action=manage');
    expect(db.bankLink.create).toHaveBeenCalledTimes(1);
    expect(db.bankLink.findUnique).toHaveBeenCalledWith({ where: { userId } });
  });

  it('normalises eligible accounts, selects by server-derived key, imports posted pages once and caps available credit', async () => {
    db.bankLink.findUnique.mockResolvedValue({ userId, providerUserId });
    const { body } = await request(app).get('/accounts').set(auth).expect(200);
    expect(body).toEqual([{ key: expect.stringMatching(/^[a-f0-9]{64}$/), label: 'Main account ••••', balance: 900.7 }]);
    await request(app).post('/sync').set(auth).send({ accountKey: 'b'.repeat(64) }).expect(409);
    expect(db.transaction.createMany).not.toHaveBeenCalled();
    db.transaction.createMany.mockResolvedValueOnce({ count: 2 }).mockResolvedValueOnce({ count: 0 });
    const { body: imported } = await request(app).post('/sync').set(auth).send({ accountKey: body[0].key }).expect(200);
    expect(imported).toMatchObject({ connected: true, syncedAt: today, balance: 900.7, imported: 2 });
    expect(imported).not.toHaveProperty('accountId');
    const { data, skipDuplicates } = db.transaction.createMany.mock.calls[0][0];
    expect(skipDuplicates).toBe(true);
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ userId, type: 'EXPENSE', amount: 13.3, source: 'linked_bank' });
    expect(data[1]).toMatchObject({ userId, type: 'INCOME', amount: 500 });
    db.bankLink.findUnique.mockResolvedValue(connected);
    const repeated = await request(app).post('/sync').set(auth).send({}).expect(200);
    expect(repeated.body.imported).toBe(0);
    expect(db.transaction.createMany.mock.calls[1][0].data).toEqual(data);
  });

  it('rejects stale sync results if the link disappeared mid-fetch', async () => {
    db.bankLink.findUnique.mockResolvedValueOnce(connected).mockResolvedValueOnce(null);
    await request(app).post('/sync').set(auth).send({}).expect(409);
    expect(db.transaction.createMany).not.toHaveBeenCalled();
  });

  it('checks cursor ownership and rejects a broken page before storing any balances', async () => {
    for (const next of ['https://example.org/', '/users/not-the-owner/transactions']) {
      const transport = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'test' }))
        .mockResolvedValueOnce(Response.json({ data: [], links: { next } }));
      await expect(createBasiqClient('test', transport).transactions('owner', 'acct', '2026-01-01'))
        .rejects.toMatchObject({ code: 'BANK_PROVIDER_ERROR' });
      expect(transport).toHaveBeenCalledTimes(2);
    }
    db.bankLink.findUnique.mockResolvedValue(connected);
    const original = http.getMockImplementation();
    http.mockImplementation(async (url, opts) => url.includes('/transactions')
      ? Response.json({ data: [{ ...posted, account: 'other-account' }] }) : original(url, opts));
    await request(app).post('/sync').set(auth).send({}).expect(502);
    expect(db.transaction.createMany).not.toHaveBeenCalled();
    expect(db.bankLink.update).not.toHaveBeenCalled();
  });

  it('leaves a retryable connection on outage, then deletes only the current user’s linked rows', async () => {
    db.bankLink.findUnique.mockResolvedValue(connected);
    const original = http.getMockImplementation();
    http.mockImplementation(async (url, opts) => opts.method === 'DELETE'
      ? Response.json({ private: 'private-example' }, { status: 503 }) : original(url, opts));
    const result = await request(app).delete('/disconnect').set(auth).expect(502);
    expect(result.text).not.toContain('private-example');
    expect(db.bankLink.delete).not.toHaveBeenCalled();
    http.mockImplementation(original);
    await request(app).delete('/disconnect').set(auth).expect(204);
    expect(http).toHaveBeenCalledWith('https://au-api.basiq.io/users/provider-user', expect.objectContaining({ method: 'DELETE' }));
    expect(db.transaction.deleteMany).toHaveBeenCalledWith({ where: { userId, source: 'linked_bank' } });
    expect(db.bankLink.delete).toHaveBeenCalledWith({ where: { userId } });
  });
});
