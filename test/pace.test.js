import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleHistory } from '../client/demo/sampleHistory.js';
import { addDays } from '../server/services/calendar.js';
import { estimatePace } from '../server/services/pace.js';

const today = '2026-10-05'; // Immediately after Sydney's daylight-saving change.
const expense = (age, amount, fields = {}) => ({
  type: 'EXPENSE', category: 'Dining', day: addDays(today, -age), amount, ...fields,
});
const history = (days, amount) => Array.from({ length: days }, (_, i) => expense(days - i, amount(i)));

test('six fictional weeks yield a repeatable $30 daily estimate without exposing merchants', () => {
  for (const date of [today, '2028-03-01', '2026-01-01']) {
    const sample = sampleHistory(date);
    assert.deepEqual(sample, sampleHistory(date));
    assert.equal(sample.length, 42);
    assert.ok(sample.every((row) => row.source === 'demo_sample' && row.occurredAt < date));
    assert.deepEqual(estimatePace(sample, { today: date }), {
      sampleDays: 42, activeDays: 42, confidence: 'medium', model: 'mean',
      daily: 30, nextSeven: Array(7).fill(30), mae: 10.37, baselineMae: 10.37, reason: null,
    });
  }
});

test('a repeatable weekday pattern beats the mean on unseen days and shifts with the weekday', () => {
  for (const peak of [0, 3, 6]) {
    const samples = history(28, (i) => i % 7 === peak ? 80 : 10);
    const pace = estimatePace(samples.reverse(), { today });
    assert.equal(pace.model, 'weekday');
    assert.equal(pace.mae, 4.29);
    assert.equal(pace.baselineMae, 17.14);
    // $20 overall mean acts as one extra observation alongside four of each weekday.
    assert.deepEqual(pace.nextSeven, Array.from({ length: 7 }, (_, i) => i === peak ? 68 : 12));
    assert.equal(pace.daily, pace.nextSeven[0]);
  }
});

test('validation uses only earlier data, then refits on the whole window', () => {
  const samples = history(42, (i) => i < 35 ? 10 : 100);
  const pace = estimatePace(samples, { today });
  assert.equal(pace.baselineMae, 90);
  assert.equal(pace.mae, 90);
  assert.equal(pace.confidence, 'low');
  assert.equal(pace.model, 'mean');
  assert.equal(pace.daily, 25);
});

test('no-spend dates count as zero and same-day expenses add up in cents', () => {
  const samples = [];
  for (let age = 42; age > 0; age -= 3) samples.push(expense(age, '19.99'), expense(age, '10.01'));
  const pace = estimatePace(samples, { today });
  assert.equal(pace.sampleDays, 42);
  assert.equal(pace.activeDays, 14);
  assert.equal(pace.daily, 10);
  assert.equal(pace.confidence, 'low');
});

test('essential, unclassified, scheduled and recurring costs cannot inflate the estimate', () => {
  const samples = sampleHistory(today);
  const schedules = [{ name: 'Art Club', type: 'expense', amount: '99.00' }];
  const unrelated = [
    ...['Housing', 'Bills', 'Subscriptions', 'Other', 'Mixed / Needs Review', 'Groceries', 'Transport']
      .map((category) => expense(2, 500, { category })),
    ...[{ source: 'demo_balance' }, { type: 'INCOME' }, { type: 'SAVING' }, { source: 'scheduled' },
      { essential: true }, { scheduled: true }, { status: 'PENDING' }, { scheduleId: '1' }, { subscription: true }]
      .map((fields) => expense(1, 500, fields)),
    expense(4, 99, { merchant: ' ART   club ' }),
    ...[63, 35, 7].map((age) => expense(age, 85, { category: 'Entertainment', merchant: 'Stream' })),
  ];
  assert.deepEqual(estimatePace([...samples, ...unrelated], { today, schedules }), estimatePace(samples, { today }));
});

test('the calendar window excludes today, bad records, future dates and dates older than 42 days', () => {
  const samples = history(42, () => 10);
  const noise = [
    expense(0, 1000), expense(-1, 1000), expense(43, 1000), expense(1, -1000),
    expense(1, 'bad'), expense(1, Infinity), expense(1, 1000, { day: '2026-09-31' }),
    expense(1, 1000, { day: null, occurredAt: 'bad' }),
    expense(1, 1000, { day: null, occurredAt: new Date('2026-10-04T13:01Z') }),
  ];
  assert.deepEqual(estimatePace([...samples, ...noise], { today }), estimatePace(samples, { today }));
  const dateOnly = expense(1, 1000, { day: undefined, occurredAt: today });
  assert.equal(estimatePace([...samples, dateOnly], { today, timezone: 'America/Los_Angeles' }).daily, 10);
  const beforeMidnight = expense(1, 42, { day: undefined, occurredAt: '2026-10-04T12:59Z' });
  assert.equal(estimatePace([...samples, beforeMidnight], { today }).daily, 11);
});

test('missing, short, sparse, clustered or stale histories never imply a $0 estimate', () => {
  for (const rows of [
    [], history(20, () => 20), [42, 35, 14, 7, 1].map((age) => expense(age, 20)),
    [42, 41, 40, 3, 2, 1].map((age) => expense(age, 20)),
    history(42, () => 10).slice(0, -7),
  ]) {
    const result = estimatePace(rows, { today });
    assert.equal(result.daily, null);
    assert.equal(result.confidence, 'insufficient');
    assert.equal(result.model, null);
    assert.equal(result.mae, null);
    assert.equal(result.baselineMae, null);
    assert.deepEqual(result.nextSeven, []);
    assert.ok(result.reason);
  }
});
