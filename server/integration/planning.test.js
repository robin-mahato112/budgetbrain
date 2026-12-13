import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { addDays, localDate } from '../services/calendar.js';

test('PostgreSQL payday lifecycle, retries, isolation and forecast consistency', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.env.DATABASE_URL);
  Object.assign(process.env, {
    RESEND_API_KEY: '', MAIL_FROM: '', BASIQ_API_KEY: '', SENTRY_DSN: '', LOG_LEVEL: 'silent',
    GROQ_API_KEY: 'local-stub-only', AI_DAILY_LIMIT: '1', AI_FEATURES_ENABLED: 'true',
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(JSON.parse(init.body).messages[1].content);
    return Response.json({ choices: [{ message: { content: 'Summary' } }], usage: { prompt_tokens: 5, completion_tokens: 1 } });
  });
  const { createApp } = await import('../app.js');
  const { prisma } = await import('../lib/prisma.js');
  const app = createApp();
  const password = 'Local3-' + randomUUID();
  const ids = [];
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });
  const create = async () => {
    const { body } = await request(app).post('/api/auth/register').send({ name: 'Demo user', email: randomUUID() + '@example.com', password }).expect(201);
    ids.push(body._id);
    return (path, method = 'get') => request(app)[method]('/api/' + path).set('Authorization', 'Bearer ' + body.token);
  };
  const api = await create();
  const other = await create();
  const today = localDate(new Date(), 'Australia/Sydney');
  const nextPayday = addDays(today, 5);
  const profile = { balance: 900, nextPayday, payAmount: 1400, confidence: 'uncertain', frequency: 'fortnightly' };
  const insights = async () => (await api('finance/insights').expect(200)).body;
  const purchase = async (amount) => (await api('finance/affordability', 'post').send({ amount }).expect(200)).body;
  const save = () => api('finance/plan', 'patch').send(profile).expect(200);
  await t.test('a plan replaces a snapshot without posting income or approving an incomplete plan', async () => {
    assert.equal((await purchase(1)).affordable, false);
    for (const occurredAt of [null, '2025-02-30', '2025-02-29T11:00:00Z']) {
      await api('finance/transactions', 'post').send({ occurredAt, merchant: 'Train', category: 'Transport', amount: 3, type: 'expense' }).expect(400);
    }
    await save(); await save();
    assert.equal((await api('finance/transactions')).body.length, 0);
    const { moneyMode, forecast, plan } = await insights();
    assert.equal(moneyMode.currentBalance, 900);
    assert.equal(moneyMode.dailySafe, 180);
    assert.equal(plan.nextPayday, nextPayday);
    assert.deepEqual(forecast.horizons.map((h) => h.days), [7, 14, 30]);
    assert.equal(forecast.horizons[0].balance, 900);
    assert.equal(forecast.horizons[0].estimatedBalance, 2300);
    assert.equal((await other('finance/insights')).body.plan, null);
    await api('finance/plan', 'patch').send({ ...profile, nextPayday: '2026-02-30' }).expect(400);
  });
  await t.test('paying one recurring bill at most once releases its reserve, even with concurrent requests', async () => {
    const rent = { date: addDays(today, 1), name: 'Rent', category: 'Housing', amount: 300,
      frequency: 'weekly', type: 'expense', confirmed: true, essential: true };
    await api('finance/schedules', 'post').send(rent).expect(200);
    const before = await insights();
    const path = 'finance/schedules/' + before.schedules[0].id;
    assert.equal(before.moneyMode.guiltFreeSpending, 600);
    assert.ok(before.alerts.some((a) => a.type === 'billDueReminder'));
    assert.equal((await purchase(601)).recoveryGap, 1);
    assert.equal((await purchase(180)).horizons[0].balance, 420);
    await other(path, 'delete').expect(404);
    await other(path + '/settle', 'post').send({ expectedDate: rent.date }).expect(404);
    const pay = () => api(path + '/settle', 'post').send({ expectedDate: rent.date });
    assert.deepEqual((await Promise.all([pay(), pay()])).map((r) => r.status).sort(), [200, 409]);
    const after = await insights();
    assert.equal(after.moneyMode.currentBalance, 600);
    assert.equal(after.moneyMode.guiltFreeSpending, 600);
    assert.equal(after.moneyMode.protectedMoney, 0);
    assert.equal(after.schedules[0].date, addDays(rent.date, 7));
    await api(path, 'patch').send({ ...rent, essential: false }).expect(200);
    assert.equal((await insights()).moneyMode.protectedMoney, 0);
    await api(path, 'delete').expect(200);
  });
  await t.test('shift calculator separates projections and posted income', async () => {
    const shift = { date: today, name: 'Sunday', hours: 7.5, hourlyRate: 30, multiplier: 1.5, confirmed: false };
    await api('finance/shifts', 'post').send({ ...shift, hours: 0.01, hourlyRate: 0.01 }).expect(400);
    await api('finance/shifts', 'post').send(shift).expect(200);
    const data = await insights();
    assert.equal(data.forecast.days[0].estimatedBalance, 937.5);
    assert.equal(data.moneyMode.confirmedIncome, 0);
    const path = 'finance/shifts/' + data.shifts[0].id;
    await api(path, 'patch').send({ ...shift, confirmed: true }).expect(200);
    assert.equal((await insights()).moneyMode.confirmedIncome, 337.5);
    await api(path + '/settle', 'post').send({ expectedDate: today }).expect(200);
    assert.equal((await insights()).moneyMode.currentBalance, 937.5);
    await api(path + '/settle', 'post').send({ expectedDate: today }).expect(404);
  });
  await t.test('CSV retries preserve intentional repeats, AI and dashboard agree beyond 200 rows', async () => {
    const csv = ['date,description,amount,type', today + ',Salary,1000,income', ...Array(200).fill(today + ',Private lunch,-1,expense')].join('\n');
    const upload = () => api('finance/transactions/import', 'post').type('text/csv').send(csv);
    assert.equal((await upload()).body.imported, 201);
    assert.equal((await upload()).body.skipped, 201);
    const report = await insights();
    assert.equal(report.moneyMode.currentBalance, 1737.5);
    assert.equal(report.monthlyIncome, 1337.5);
    assert.equal(report.monthlyExpenses, 500);
    const explain = () => api('ai/explain-safe-to-spend', 'post').send({});
    await explain().expect(403);
    assert.equal(calls.length, 0);
    await api('auth/preferences', 'patch').send({ currentPassword: password, allowAiFinancialSummary: true }).expect(200);
    await explain().expect(200);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('Current balance: 1737.50'));
    assert.ok(calls[0].includes('Imported transaction count: 201'));
    assert.ok(!calls[0].includes('Private lunch'));
    await explain().expect(429);
    assert.equal((await other('finance/transactions')).body.length, 0);
  });
  await t.test('demo mode restores personal plan after disconnect', async () => {
    await api('demo-bank/connect', 'post').send({ scenario: 'watch' }).expect(201);
    const demo = await insights();
    assert.equal(demo.moneyMode.status, 'watch');
    assert.equal(demo.moneyMode.guiltFreeSpending, 80);
    await api('finance/plan', 'patch').send(profile).expect(409);
    await api('demo-bank/disconnect', 'delete').expect(200);
    assert.equal((await insights()).moneyMode.currentBalance, 1737.5);
  });
});
