import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { addDays, localDate } from '../services/calendar.js';

test('PostgreSQL shift cancellation, restoration and reduced hours', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.env.DATABASE_URL);
  Object.assign(process.env, {
    RESEND_API_KEY: '', MAIL_FROM: '', BASIQ_API_KEY: '', SENTRY_DSN: '', LOG_LEVEL: 'silent', GROQ_API_KEY: '',
  });
  const { createApp } = await import('../app.js');
  const { prisma } = await import('../lib/prisma.js');
  const app = createApp();
  const ids = [];
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });
  async function register() {
    const { body } = await request(app).post('/api/auth/register').send({
      name: 'Shift tester', email: randomUUID() + '@example.com', password: 'Local3-' + randomUUID(),
    }).expect(201);
    ids.push(body._id);
    return (method, path) => request(app)[method]('/api/finance/' + path).set('Authorization', 'Bearer ' + body.token);
  }
  const api = await register();
  const other = await register();
  const insights = async () => (await api('get', 'insights').expect(200)).body;
  const today = localDate(new Date(), 'Australia/Sydney');
  const shift = { date: addDays(today, 1), name: 'Cafe', hours: 6, hourlyRate: 30, multiplier: 1, confirmed: true };
  const nextPayday = addDays(today, 5);
  await api('post', 'shifts').send(shift).expect(200);
  assert.deepEqual((await insights()).forecast.beforePayday, []);
  await api('patch', 'plan').send({
    balance: 200, nextPayday, payAmount: 700, confidence: 'confirmed', frequency: 'fortnightly',
  }).expect(200);
  await api('post', 'schedules').send({
    name: 'Rent', date: addDays(today, 2), amount: 300, type: 'expense', category: 'Housing',
    frequency: 'one-time', confirmed: true, essential: true,
  }).expect(200);
  const active = await insights();
  const path = 'shifts/' + active.shifts[0].id;
  const expectedDate = shift.date;
  const status = (cancelled) => api('patch', path + '/status').send({ expectedDate, cancelled });
  const settle = () => api('post', path + '/settle').send({ expectedDate });
  assert.equal(active.shifts[0].cancelled, false);
  assert.equal(active.moneyMode.guiltFreeSpending, 80);
  assert.deepEqual(active.forecast.beforePayday.map((e) => e.name), ['Cafe', 'Rent']);

  await t.test('refuses changes by another user, stale dates and invalid updates', async () => {
    await other('patch', path + '/status').send({ expectedDate, cancelled: true }).expect(404);
    await other('post', path + '/settle').send({ expectedDate }).expect(404);
    await api('patch', path + '/status').send({ expectedDate: today, cancelled: true }).expect(409);
    await status('false').expect(400);
    await api('patch', path).send({ ...shift, cancelled: true }).expect(400);
    assert.equal((await insights()).shifts[0].cancelled, false);
  });
  await t.test('cancellation is retryable, recalculates the shortfall and blocks settlement', async () => {
    await Promise.all([status(true).expect(200), status(true).expect(200)]);
    const cancelled = await insights();
    assert.deepEqual(cancelled.shifts[0], { ...active.shifts[0], cancelled: true });
    assert.equal(cancelled.moneyMode.confirmedIncome, 0);
    assert.equal(cancelled.moneyMode.recoveryGap, 100);
    assert.deepEqual(cancelled.forecast.beforePayday.map((e) => e.name), ['Rent']);
    assert.equal(cancelled.forecast.days[1].estimatedBalance, 200);
    assert.equal((await settle().expect(409)).body.error.code, 'SHIFT_CANCELLED');
    await api('patch', path).send({ ...shift, hours: 2 }).expect(409);
    assert.deepEqual((await api('get', 'transactions').expect(200)).body, []);
  });
  await t.test('restoration keeps confirmation and edited hours change only projected income', async () => {
    await status(false).expect(200);
    await status(false).expect(200);
    const restored = await insights();
    assert.deepEqual(restored.shifts, active.shifts);
    assert.equal(restored.moneyMode.guiltFreeSpending, 80);
    await api('patch', path).send({ ...shift, hours: 3 }).expect(200);
    const shortened = await insights();
    assert.equal(shortened.moneyMode.confirmedIncome, 90);
    assert.equal(shortened.moneyMode.recoveryGap, 10);
    assert.equal(shortened.moneyMode.currentBalance, 200);
    assert.equal(shortened.transactionCount, 0);
  });
  await t.test('estimated shifts stay estimated after restoration and only post once when received', async () => {
    await api('patch', path).send({ ...shift, hours: 3, confirmed: false }).expect(200);
    await status(true).expect(200);
    assert.equal((await insights()).forecast.days[1].estimatedBalance, 200);
    await status(false).expect(200);
    const restored = await insights();
    assert.equal(restored.shifts[0].confirmed, false);
    assert.equal(restored.moneyMode.confirmedIncome, 0);
    assert.equal(restored.forecast.days[1].estimatedBalance, 290);
    assert.equal(restored.transactionCount, 0);
    await settle().expect(200);
    await status(true).expect(404);
    await settle().expect(404);
    assert.deepEqual((await api('get', 'transactions').expect(200)).body.map((row) => row.amount), [90]);
  });
});
