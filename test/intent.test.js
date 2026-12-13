import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyQuestion } from '../client/demo/intent.js';

// Independent phrasings, including overlapping vocabulary and currency formats.
const questions = {
  why: ['Can I still cover my rent?', 'Why would that leave me short?', 'Please explain why my rent is at risk.'],
  next: ['How could I make the phone cheaper?', 'What are my other options?', 'How do I fix the shortfall?'],
  wait: ['Would it help if I waited until pay day?', 'Should I buy it later?', 'Can I postpone this purchase?'],
  limit: ['How much can I safely spend today?', 'My maximum phone budget?', 'What’s the highest safe price?'],
  daily: ['How much could I spend each day?', 'Daily limit until payday?', 'What is my daily spending limit?', 'How much per day until I get paid?'],
  price: ['Would the phone fit at $439?', 'How about 610 dollars instead?', 'Can I afford a phone for $520 and still pay rent?', 'What if I spent AUD 490.25?', 'If it costs $500 will I have enough money for rent?'],
  rent: ['What if my rent goes up to $725?', 'RENT WAS $280 TOMORROW', 'How about $199 rent instead?', 'If rent is $500 can I afford this phone?'],
  balance: ['What if I only had $1,230?', 'My starting balance is $1,995.50', 'How about 740 in my account?'],
  other: ['Tell me about the weather today.', 'Who won the league?', 'Which phone brand is best?', 'When is rent due tomorrow?'],
};
for (const [intent, phrases] of Object.entries(questions)) {
  test('classifies ' + intent + ' paraphrases on-device', () => {
    for (const phrase of phrases) assert.equal(classifyQuestion(phrase), intent, phrase);
  });
}

test('empty or unsupported input cannot edit a value', () => {
  for (const text of [undefined, null, 42, {}, '', '??!!', '😂', 'a'.repeat(301), '###']) {
    assert.equal(classifyQuestion(text), 'other');
  }
  for (const text of ['My balance', 'What if rent went up?', 'Can I afford this phone?']) {
    assert.ok(!['rent', 'balance', 'price'].includes(classifyQuestion(text)));
  }
});

test('number placeholders generalise beyond the illustrated amounts', () => {
  for (const amount of ['1', '92', '180.25', '2,999']) {
    assert.equal(classifyQuestion('How about $' + amount + '?'), 'price');
    assert.equal(classifyQuestion('What if rent was $' + amount + '?'), 'rent');
    assert.equal(classifyQuestion('Change the balance to $' + amount), 'balance');
  }
});
