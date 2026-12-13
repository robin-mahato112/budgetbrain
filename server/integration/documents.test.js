import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { localDate, addDays } from '../services/calendar.js';

test('PostgreSQL scopes previews, confirms income once and keeps unpaid bills out of the ledger', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(!process.env.RESEND_API_KEY, 'Use an isolated test database with email delivery disabled.');
  const app = createApp();
  const ids = [];
  t.after(async () => {
    try { await prisma.user.deleteMany({ where: { id: { in: ids } } }); }
    finally { await prisma.$disconnect(); }
  });
  const register = async (name) => {
    const response = await request(app).post('/api/auth/register').send({
      name, email: randomUUID() + '@example.com', password: 'Sample1-' + randomUUID(),
    }).expect(201);
    ids.push(response.body._id);
    return { Authorization: 'Bearer ' + response.body.token };
  };
  const a = await register('Alpha');
  const b = await register('Beta');
  const path = '/api/finance/documents';
  const where = { userId: ids[0] };
  const quick = () => request(app).post(path + '/quick-add').set(a)
    .send({ text: 'I got paid $500 from Cafe' }).expect(201);
  const confirm = (id, headers, data = {}) =>
    request(app).post(path + '/' + id + '/confirm').set(headers).send(data);

  const { body: draft } = await quick();
  assert.equal(draft.extractedData.items[0].type, 'income');
  assert.equal((await request(app).get(path).set(a).expect(200)).body[0].id, draft.id);
  assert.deepEqual((await request(app).get(path).set(b).expect(200)).body, []);
  await confirm(draft.id, b).expect(404);
  await request(app).delete(path + '/' + draft.id).set(b).expect(404);
  await confirm(draft.id, a, { editedData: { items: [] } }).expect(400);
  assert.equal(await prisma.transaction.count({ where }), 0);

  const responses = await Promise.all(Array.from({ length: 3 }, () => confirm(draft.id, a)));
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 404, 404]);
  const rows = await prisma.transaction.findMany({ where });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'quick_add');
  assert.equal(rows[0].type, 'INCOME');
  assert.equal(Number(rows[0].amount), 500);

  const tomorrow = addDays(localDate(new Date(), 'Australia/Sydney'), 1);
  const upload = await request(app).post(path + '/upload').set(a)
    .set('Content-Type', 'text/plain').set('X-Document-Kind', 'invoice').set('X-File-Name', 'invoice1234.txt')
    .send('Example Telecom\nPayment due ' + tomorrow + '\nAmount Due $32.67').expect(201);
  const { body: bill } = await confirm(upload.body.id, a).expect(201);
  assert.equal(Number(bill.schedule.amount), 32.67);
  assert.equal(bill.schedule.date.slice(0, 10), tomorrow);
  assert.equal(await prisma.transaction.count({ where }), 1);
  assert.equal(await prisma.schedule.count({ where }), 1);

  const { body: expired } = await quick();
  await prisma.documentPreview.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } });
  assert.deepEqual((await request(app).get(path).set(a).expect(200)).body, []);
  await confirm(expired.id, a).expect(404);
  assert.equal(await prisma.transaction.count({ where }), 1);
});
