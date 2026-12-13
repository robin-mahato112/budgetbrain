// Requires a migrated test database. All writes are scoped to two random users.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';

test('account lifecycle, consent, single-use email links and isolated data removal', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to the test database');
  Object.assign(process.env, {
    RESEND_API_KEY: 'test-key', MAIL_FROM: 'sample@example.com',
    SENTRY_DSN: '', BASIQ_API_KEY: '', GROQ_API_KEY: '', LOG_LEVEL: 'silent',
  });
  const emails = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.resend.com/emails');
    emails.push(JSON.parse(init.body));
    return { ok: true };
  });
  const { createApp } = await import('../app.js');
  const { prisma } = await import('../lib/prisma.js');
  const agent = request(createApp());
  const password = 'abcExample123';
  const nextPassword = 'resetExample234';
  const account = (name) => ({ name, email: randomUUID() + '@example.com', password });
  const alpha = account('Test account A');
  const beta = account('Test account B');
  const auth = (token) => ({ Authorization: 'Bearer ' + token });
  const mailToken = (n) => emails[n].text.match(/#token=([a-f0-9]{64})/)[1];
  const root = '/api/auth/';
  const created = [];
  t.after(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: created } } });
    } finally {
      await prisma.$disconnect();
    }
  });
  const register = async (body) => {
    const { body: user } = await agent.post(root + 'register').send(body).expect(201);
    created.push(user._id);
    return user;
  };
  const { _id: uid, token, ...user } = await register(alpha);
  assert.equal(user.verificationSent, true);
  assert.equal(user.emailVerified, false);
  assert.equal(user.preferences.allowAiFinancialSummary, false);
  assert.equal(emails.length, 1);
  const verify = mailToken(0);
  const stored = await prisma.user.findUnique({ where: { id: uid } });
  assert.ok(stored.verifyTokenHash && stored.verifyTokenHash !== verify);
  await agent.post(root + 'verify-email').send({ token: verify }).expect(200);
  await agent.post(root + 'verify-email').send({ token: verify }).expect(400);
  assert.equal((await agent.get(root + 'me').set(auth(token)).expect(200)).body.emailVerified, true);

  const other = await register(beta);
  const bid = other._id;
  const patchPreferences = (data) => agent.patch(root + 'preferences').set(auth(token)).send(data);
  await patchPreferences({ allowAiFinancialSummary: true }).expect(403);
  await patchPreferences({ allowAiFinancialSummary: true, currentPassword: 'wrong' }).expect(403);
  await patchPreferences({ allowAiFinancialSummary: true, currentPassword: password }).expect(200);
  await patchPreferences({ paydayReminder: false, defaultPayday: 'Thursday', timezone: 'Australia/Perth' }).expect(200);
  const prefs = (await agent.get(root + 'preferences').set(auth(token)).expect(200)).body;
  assert.equal(prefs.allowAiFinancialSummary, true);
  assert.equal(prefs.defaultPayday, 'Thursday');
  assert.equal(prefs.paydayReminder, false);
  assert.equal(prefs.timezone, 'Australia/Perth');
  assert.ok(!('currentPassword' in prefs));
  assert.equal((await agent.get(root + 'preferences').set(auth(other.token)).expect(200)).body.allowAiFinancialSummary, false);

  for (const userId of [uid, bid]) {
    await prisma.chat.create({ data: {
      userId, title: 'hello', messages: { create: [{ role: 'USER', content: 'hello' }] },
    } });
    await prisma.transaction.create({ data: {
      userId, merchant: 'Lunch', amount: 14, type: 'EXPENSE', category: 'Dining',
      occurredAt: new Date(), importKey: randomUUID(),
    } });
    await prisma.documentPreview.create({ data: {
      userId, fileName: 'demo.txt', mimeType: 'text/plain', kind: 'receipt', extractedData: { amount: 123 },
      extractionMessage: 'preview', extractionStatus: 'ok', expiresAt: new Date(Date.now() + 100000),
    } });
    await prisma.plan.create({ data: {
      userId, balance: 200, balanceAt: new Date(), nextPayday: new Date(), payAmount: 300,
      anchorDay: 3, frequency: 'weekly', confidence: 'confirmed',
    } });
  }
  const data = (await agent.get(root + 'export').set(auth(token)).expect(200)).body.data;
  assert.equal(data.transactions.length, 1);
  assert.ok(!('importKey' in data.transactions[0]));
  assert.equal(data.chats[0].messages.length, 1);
  assert.equal(data.documentPreviews.length, 1);
  assert.ok(!('passwordHash' in data));
  assert.ok(!('verifyTokenHash' in data));
  assert.equal(data.plan.userId, uid);
  for (const kind of ['finance', 'history', 'documents']) {
    const remove = (pwd) => agent.delete(root + 'data/' + kind).set(auth(token)).send({ password: pwd });
    await remove('incorrect').expect(403);
    await remove(password).expect(204);
  }
  const count = (category, userId) => prisma[category].count({ where: { userId } });
  for (const category of ['plan', 'transaction', 'chat', 'documentPreview']) {
    assert.equal(await count(category, uid), 0);
    assert.equal(await count(category, bid), 1);
  }
  assert.equal(await prisma.message.count({ where: { chat: { userId: bid } } }), 1);

  await agent.post(root + 'forgot-password').send({ email: alpha.email }).expect(202);
  for (let i = 0; i < 40 && emails.length < 3; i++) await new Promise((resolve) => setTimeout(resolve, 50));
  const reset = mailToken(2);
  const requests = await Promise.all([0, 1].map(() => agent.post(root + 'reset-password')
    .send({ token: reset, password: nextPassword })));
  assert.deepEqual(requests.map((x) => x.status).sort(), [200, 400]);
  await agent.get(root + 'me').set(auth(token)).expect(401);
  await agent.post(root + 'login').send({ email: alpha.email, password }).expect(401);
  const login = await agent.post(root + 'login').send({ email: alpha.email, password: nextPassword }).expect(200);
  const session = login.body.token;
  const updated = (await agent.patch(root + 'me').set(auth(session))
    .send({ email: randomUUID() + '@example.com', currentPassword: nextPassword }).expect(200)).body;
  assert.equal(updated.emailVerified, false);
  await agent.get(root + 'me').set(auth(session)).expect(401);
  await agent.get(root + 'me').set(auth(updated.token)).expect(200);
  await agent.post(root + 'logout').set(auth(updated.token)).expect(204);
  await agent.get(root + 'me').set(auth(updated.token)).expect(401);
  await agent.delete(root + 'account').set(auth(other.token)).send({ password }).expect(200);
  assert.equal(await count('documentPreview', bid), 0);
  assert.equal(await count('transaction', bid), 0);
});
