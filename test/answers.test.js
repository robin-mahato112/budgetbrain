import test from 'node:test';
import assert from 'node:assert/strict';
import { answerQuestion } from '../client/demo/assistant.js';

const plan = { price: 650, balance: 900, rent: 300 };

test('each suggested question explains the entered figures', () => {
  assert.match(answerQuestion('Explain the result', plan).text, /\$250.*\$300.*\$50 short/);
  assert.match(answerQuestion('What could I change?', plan).text, /\$50.*\$600/);
  assert.match(answerQuestion('What if I wait?', plan).text, /\$600.*five days/);
  assert.match(answerQuestion('How much can I spend each day?', plan).text, /\$120.00 per day/);
  assert.match(answerQuestion('How much can I spend?', plan).text, /\$600/);
});

test('typed comparisons change just one figure and never modify the plan', () => {
  for (const [question, name, amount, expected] of [
    ['What if the phone cost $520?', 'price', 520, '$80 left'],
    ['My rent is $400', 'rent', 400, '$150 short'],
    ['What if my balance was $1,200?', 'balance', 1200, '$250 left'],
  ]) {
    const answer = answerQuestion(question, plan);
    assert.equal(answer.change.name, name);
    assert.equal(answer.change.value, amount);
    assert.ok(answer.text.includes(expected), answer.text);
  }
  assert.deepEqual(plan, { price: 650, balance: 900, rent: 300 });
});

test('the demo declines ambiguous, relative, unsupported and multi-amount changes', () => {
  for (const input of ['What if the phone cost $520.95?', 'phone $500 and rent $300', 'charge $70 less', 'rent $20 extra',
    'What if the phone cost -$35?', 'What if the phone cost $52000?', 'What if rent was $0?', 'How much is bitcoin?']) {
    assert.equal(answerQuestion(input, plan).change, undefined, input);
  }
});

test('missing rent money and a zero buffer remain distinct', () => {
  assert.match(answerQuestion('Explain the result', { ...plan, price: 600 }).text, /covers tomorrow’s rent exactly/);
  assert.match(answerQuestion('Explain the result', { ...plan, balance: 200 }).text, /exceeds the balance by \$100/);
  assert.match(answerQuestion('Explain the result', { ...plan, price: 1200 }).text, /gap would be \$600/);
});
