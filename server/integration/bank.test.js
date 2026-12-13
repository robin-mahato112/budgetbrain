import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';

test('hosted bank consent, concurrent sync, reconciliation and disconnect with PostgreSQL', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.env.DATABASE_URL, 'Set a disposable test database URL');
  Object.assign(process.env, {
    BASIQ_API_KEY: 'test-connector', GROQ_API_KEY: '', RESEND_API_KEY: '', SENTRY_DSN: '', LOG_LEVEL: 'silent',
  });
  const now = new Date().toISOString();
  const remoteId = randomUUID();
  const account = {
    id: 'fixture', displayName: 'Everyday', currency: 'AUD', status: 'available', class: { type: 'transaction' },
    balance: '1600.47', availableFunds: '1399.22', lastUpdated: now,
  };
  const lunch = { id: 'meal', description: 'Cafe', account: account.id, amount: '-20.50', status: 'posted', currency: 'AUD', postDate: now };
  let revoked = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, 'https://au-api.basiq.io');
    const path = '/users/' + remoteId;
    if (pathname === '/token') {
      assert.equal(options.headers.Authorization, 'Basic test-connector');
      return Response.json({ access_token: options.body.get('scope') });
    }
    if (pathname === '/users') return Response.json({ id: remoteId });
    if (pathname === path + '/accounts') return Response.json({ data: [account] });
    if (pathname === path + '/transactions') {
      return Response.json({ data: [lunch, { ...lunch, id: 'pay', description: 'Salary', amount: '1800' }, lunch] });
    }
    if (pathname === path && options.method === 'DELETE') {
      revoked = true;
      return new Response(null, { status: 204 });
    }
    throw new Error('Unexpected provider endpoint');
  });

  const { prisma } = await import('../lib/prisma.js');
  const { createApp } = await import('../app.js');
  const api = request(createApp());
  const users = [];
  t.after(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await prisma.$disconnect();
    }
  });
  async function accountForTest() {
    const { id } = await prisma.user.create({ data: {
      name: 'Connector test', email: randomUUID() + '@example.com', passwordHash: 'fixture', emailVerifiedAt: new Date(),
    } });
    users.push(id);
    return { id, auth: { Authorization: 'Bearer ' + jwt.sign({ id, v: 0 }, process.env.JWT_SECRET) } };
  }

  const { id: userId, auth } = await accountForTest();
  const second = await accountForTest();
  const start = () => api.post('/api/bank/consent').set(auth).send({ accepted: true });
  await start().expect(200);
  const choices = await api.get('/api/bank/accounts').set(auth).expect(200);
  const accountKey = choices.body[0].key;
  const sync = (headers) => api.post('/api/bank/sync').set(headers).send({ accountKey });
  await sync(second.auth).expect(409);
  const demo = () => api.post('/api/demo-bank/connect').set(auth).send({ scenario: 'freedom' });
  await demo().expect(409);
  const [first, again] = await Promise.all([sync(auth).expect(200), sync(auth).expect(200)]);
  assert.equal(first.body.imported + again.body.imported, 2);
  const rows = await prisma.transaction.findMany({ where: { userId } });
  assert.equal(rows.length, 2);
  assert.equal(rows.find((x) => x.type === 'EXPENSE').amount.toNumber(), 20.5);

  const insights = async () => (await api.get('/api/finance/insights').set(auth).expect(200)).body;
  const before = await insights();
  assert.equal(before.linkedBalance, 1399.22);
  assert.equal(before.moneyMode.currentBalance, 1399.22);
  const nextPayday = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  await api.patch('/api/finance/plan').set(auth).send({
    balance: 1399.22, payAmount: 1500, nextPayday, frequency: 'weekly', confidence: 'confirmed',
  }).expect(200);
  const plan = await prisma.plan.findUnique({ where: { userId } });
  assert.equal(plan.balance, null, 'provider balances must stay out of personal plan records');
  assert.equal(plan.balanceAt, null);
  assert.equal((await insights()).plan.balance, 1399.22);
  await api.post('/api/finance/transactions').set(auth).send({
    merchant: 'My invoice', category: 'Bills', type: 'expense', amount: 12,
  }).expect(201);
  assert.equal((await insights()).moneyMode.currentBalance, 1387.22);
  await api.delete('/api/bank/disconnect').set(auth).expect(204);
  assert.ok(revoked);
  const after = await insights();
  assert.equal(after.linkedBalance, null);
  assert.equal(after.moneyMode.status, 'setup');
  assert.equal(await prisma.transaction.count({ where: { userId } }), 1);
  assert.equal(await prisma.bankLink.count({ where: { userId } }), 0);
  await demo().expect(201);
  await start().expect(409);
});
