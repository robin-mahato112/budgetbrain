import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { prisma } from '../lib/prisma.js';
import { createApp } from '../app.js';
import { targetMonth } from '../services/targets.js';

test('PostgreSQL scopes limits, savings and debt tracking without posting transactions', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  const app = createApp();
  const users = [];
  t.after(async () => {
    try { await prisma.user.deleteMany({ where: { id: { in: users } } }); }
    finally { await prisma.$disconnect(); }
  });
  const signup = async () => {
    const { id } = await prisma.user.create({ data: {
      email: randomUUID() + '@example.com', name: 'Goal test', passwordHash: 'fixture',
    } });
    users.push(id);
    const token = jwt.sign({ id, v: 0 }, process.env.JWT_SECRET);
    return (path, method = 'get') => request(app)[method]('/api/finance/' + path).set('Authorization', 'Bearer ' + token);
  };
  const mine = await signup(), other = await signup();
  await mine('budgets', 'post').send({ limit: 50.001, category: 'Taxi' }).expect(400);
  await mine('goals', 'post').send({ name: 'Trip', target: 500, deadline: '2026-02-29' }).expect(400);
  await mine('debts', 'post').send({ name: 'Car', balance: 45, minimumPayment: 1, annualRate: 100.1 }).expect(400);
  const attempts = await Promise.all(['Fuel', ' FUEL '].map(category => mine('budgets', 'post').send({ category, limit: 120 })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
  const budget = attempts.find(r => r.status === 201).body;
  assert.equal(budget.month, targetMonth());
  const goal = (await mine('goals', 'post').send({ name: 'Holiday', target: 1000, monthly: 70, deadline: '2028-02-29' }).expect(201)).body;
  assert.equal(goal.current, 0);
  const debt = (await mine('debts', 'post').send({ name: 'Car', balance: 285, annualRate: 6.125, minimumPayment: 25 }).expect(201)).body;
  const updates = [
    ['budgets', budget, { category: 'Transport', limit: 95.31 }],
    ['goals', goal, { current: 32.51, monthly: null }],
    ['debts', debt, { balance: 159.99 }],
  ];
  for (const [kind, row, patch] of updates) {
    const path = kind + '/' + row.id;
    assert.deepEqual((await other(kind).expect(200)).body, []);
    await other(path, 'patch').send(patch).expect(404);
    await other(path, 'delete').expect(404);
    await mine(path, 'patch').send({ userId: users[1] }).expect(400);
    assert.deepEqual((await mine(path, 'patch').send(patch).expect(200)).body, { ...row, ...patch });
    assert.deepEqual((await mine(kind).expect(200)).body, [{ ...row, ...patch }]);
  }
  const result = (await mine('insights').expect(200)).body;
  assert.equal(result.totalDebt, 159.99);
  assert.equal(result.currentSavings, 32.51);
  assert.equal(result.debts[0].annualRate, 6.125);
  assert.equal(result.goals[0].deadline, '2028-02-29');
  assert.equal(result.budgets[0].limit, 95.31);
  assert.deepEqual((await mine('transactions').expect(200)).body, []);
  assert.deepEqual(result.schedules, []);
  for (const [kind, row] of updates) {
    await mine(kind + '/' + row.id, 'delete').expect(200);
    assert.deepEqual((await mine(kind).expect(200)).body, []);
  }
});
