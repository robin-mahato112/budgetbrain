import assert from 'node:assert/strict';
import test from 'node:test';
import { answerCoach } from '../client/demo/coach.js';
import { DEFAULT_PLAN, simulatePlan } from '../client/demo/payday.js';

const now = new Date('2026-02-23T01:00:00Z');
function scenario(changes = {}) {
  const plan = Object.freeze({ ...DEFAULT_PLAN, ...changes });
  const simulate = patch => simulatePlan({ ...plan, ...patch }, now);
  return { plan, result: simulate({}), simulate };
}

test('the proactive tip checks actual exposure to losing the shift', () => {
  const context = scenario();
  const answer = answerCoach('', context);
  const cancelled = context.simulate({ cancelled: true });
  assert.deepEqual(answer.patch, { cancelled: true });
  assert.equal(cancelled.gap, 90);
  assert.equal(cancelled.safeDaily, 12);
  assert.match(answer.text, /\$90 gap.*\$12 per day/);
  for (const safe of [scenario({ balance: 900 }), scenario({ cancelled: true, daily: 10 })]) {
    assert.equal(answerCoach('', safe).patch, undefined);
  }
});

test('loss of a shift distinguishes the first shortfall from the largest one', () => {
  const context = scenario();
  for (const phrase of ['What if my shift is cancelled?', 'What if I lose my shift?', 'If my shift gets canceled?', 'What if I missed my shift?']) {
    const answer = answerCoach(phrase, context);
    assert.deepEqual(answer.patch, { cancelled: true }, phrase);
    assert.match(answer.text, /\$180.*\$60 short on 27 Feb \(Utilities\).*\$90/);
  }
  assert.equal(context.plan.cancelled, false);
  assert.equal(context.result.ending, 90);
  assert.match(answerCoach('When will I run out?', context).text, /\$90 left/);
  assert.match(answerCoach('When will I run out?', scenario({ cancelled: true })).text, /27 Feb.*Utilities.*\$90/);
});

test('daily limit, maximum purchase and payday use distinct values', () => {
  const context = scenario();
  for (const query of ['What can I spend per day?', 'Daily limit?', 'How much can I spend each day?', 'Safe daily spend until payday?']) {
    assert.match(answerCoach(query, context).text, /\$48 per day.*28 Feb/, query);
  }
  assert.match(answerCoach('How much can I spend today?', context).text, /\$90.*\$30 per day/);
  assert.match(answerCoach('When is payday?', context).text, /28 Feb.*5 days/);
  assert.match(answerCoach('Daily limit?', scenario({ balance: 100 })).text, /Even with \$0.*\$200 gap/);
});

test('hour and purchase comparisons use the shared dated projection, with no automatic edits', () => {
  const context = scenario();
  const shift = answerCoach('What if I work 3 hours?', context);
  assert.deepEqual(shift.patch, { hours: 3 });
  assert.match(shift.text, /\$90.*\$0 left.*no buffer/);
  const phone = answerCoach('Can I afford a $650 phone?', context);
  assert.deepEqual(phone.patch, { purchase: 650 });
  assert.match(phone.text, /\$650.*\$110 short on 23 Feb.*\$560/);
  const changed = answerCoach('Can I afford a $650 phone?', scenario({ balance: 1200 }));
  assert.match(changed.text, /\$100 left/);
  assert.equal(context.plan.purchase, 0);
  assert.equal(context.plan.hours, 6);
});

test('cancelled or later shifts add no earnings, even when the question suggests hours', () => {
  const context = scenario({ cancelled: true });
  for (const question of ['What if I work 3 hours?', 'What if I earn $90 per hour?', 'How much do I earn?']) {
    const response = answerCoach(question, context);
    assert.equal(response.patch, undefined);
    assert.match(response.text, /cancelled.*excluded/);
  }
  const restored = answerCoach('Restore my shift', context);
  assert.deepEqual(restored.patch, { cancelled: false });
  assert.match(restored.text, /\$180.*\$90 left/);
  const late = answerCoach('What if I work 3 hours?', scenario({ shiftDay: 5 }));
  assert.match(late.text, /\$0 before payday.*\$90/);
});

test('recovery proposes one change that improves the lowest balance and confirms residual gaps', () => {
  for (const [changes, patch, gap] of [
    [{ cancelled: true }, { daily: 12 }, 0],
    [{ purchase: 650 }, { purchase: 0 }, 0],
    [{ balance: 430 }, { paused: true }, 0],
    [{ balance: 100 }, { daily: 0 }, 200],
  ]) {
    const context = scenario(changes);
    const answer = answerCoach('How can I recover?', context);
    assert.deepEqual(answer.patch, patch);
    const trial = context.simulate(patch);
    assert.equal(trial.gap, gap);
    assert.ok(trial.gap < context.result.gap);
    assert.match(answer.text, gap ? /\$200/ : /reach payday/);
  }
  const essentials = answerCoach('How can I recover?', scenario({ balance: 100, paused: true, daily: 0 }));
  assert.equal(essentials.patch, undefined);
  assert.match(essentials.text, /essentials.*\$160.*Rent.*26 Feb/);
});

test('accepts a single absolute amount, in cents or decimal hours, including short units', () => {
  const context = scenario();
  for (const [question, patch] of [
    ['What if rent is $290.25?', { rent: 290.25 }],
    ['My balance is AUD 1,200.50', { balance: 1200.5 }],
    ['Can I spend $21.05 a day?', { daily: 21.05 }],
    ['Would I make it if I worked 3.25 hrs?', { hours: 3.25 }],
    ['What if I work 4h?', { hours: 4 }],
    ['What if I earn $36.50 per hour?', { rate: 36.5 }],
    ['If my electricity bill is $35?', { bill: 35 }],
    ['Can I afford $100,000?', { purchase: 100000 }],
  ]) {
    const answer = answerCoach(question, context);
    assert.deepEqual(answer.patch, patch, question);
    assert.ok(answer.label);
  }
});

test('unsupported topics, bad units and conflicting or relative changes cannot trigger a preview', () => {
  const context = { ...scenario(), simulate() { assert.fail('unexpected simulation'); } };
  for (const query of [
    null, undefined, 1, 'x'.repeat(301), 'What is bitcoin?', 'Can I afford a $100,001 phone?',
    'Can I spend $10,000.01 a day?', 'Can I afford a 10k phone?', 'What if I work 24.5 hours?',
    'What if I work 4 extra hours?', 'I work 4 hours and buy a $50 game', 'Can I spend $.50?',
    'My rent goes up by $20', 'What if I spend -$15?', 'Can I afford $1,00?', 'Can I afford $1.333?',
    'Buy a $500 phone without my shift', 'What if I skip my shift and pause subscriptions?',
    'What if I work $3 hours?', 'Can I afford a £500 phone?', 'What if I pay USD 30 for rent?',
  ]) {
    assert.equal(answerCoach(query, context).patch, undefined, String(query));
  }
});
