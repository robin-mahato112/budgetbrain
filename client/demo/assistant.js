import { formatCurrency as money } from '../src/utils/formatCurrency.js';
import { classifyQuestion } from './intent.js';
import { previewPurchase } from './check.js';

// Only the intent is learned. Every figure, including a second hypothetical
// purchase, comes from the same calculation as the panels on screen.
const help = 'Try “What if the phone cost $500?”, “How much can I spend each day?” or “What if rent were $400?”';
const labels = { price: 'phone price', rent: 'rent', balance: 'balance' };

function explain({ balance, rent, price }, result) {
  if (result.outcome === 'rent') {
    return 'Rent alone exceeds the balance by ' + money(rent - balance) + '. The phone would increase that gap to ' + money(result.recoveryGap) + '.';
  }
  if (result.outcome === 'cash') {
    return 'The phone alone exceeds the balance by ' + money(price - balance) + '. Including rent, the gap would be ' + money(result.recoveryGap) + '.';
  }
  const after = 'Paying ' + money(price) + ' for the phone leaves ' + money(result.left) + '. ';
  if (result.outcome === 'exact') return after + 'That covers tomorrow’s rent exactly. There’s nothing left for other costs until payday.';
  if (result.outcome === 'short') return after + 'Rent is ' + money(rent) + ' tomorrow, so you’d be ' + money(result.recoveryGap) + ' short before payday.';
  return after + 'After ' + money(rent) + ' rent tomorrow, you’d have ' + money(result.remainingGuiltFree) + ' for the rest of the five days.';
}

function compare(question, intent, plan) {
  const clean = question.replace(/(\d),(?=\d{3}\b)/g, '$1');
  const numbers = clean.match(/\d+(?:\.\d+)?/g) ?? [];
  const value = Number(numbers[0]);
  if (numbers.length !== 1 || !Number.isInteger(value) || value > 9999 || value < (intent === 'balance' ? 0 : 1)
      || /[-−]\s*\$?\s*\d|\d\s*(?:%|k\b)|\b(?:less|extra|more|increase|reduce|discount|off|cheaper|higher|lower|plus|minus)\b/i.test(clean)) {
    return { text: 'Give one new total in whole dollars up to $9,999. ' + help };
  }
  const alternative = { ...plan, [intent]: value };
  const trial = previewPurchase(alternative.balance, alternative.rent, alternative.price);
  return {
    text: 'With ' + (intent === 'rent' ? 'rent' : 'the ' + labels[intent]) + ' at ' + money(value) + ', ' +
      (trial.recoveryGap ? 'you’d be ' + money(trial.recoveryGap) + ' short.' :
        'you’d have ' + money(trial.remainingGuiltFree) + ' left after the phone and rent.') +
      ' The phone and rent together would cost ' + money(alternative.price + alternative.rent) +
      ' against a ' + money(alternative.balance) + ' balance.',
    change: { name: intent, value, label: 'Use this ' + labels[intent] },
  };
}

export function answerQuestion(text, plan) {
  const { balance, rent, price } = plan;
  const result = previewPurchase(balance, rent, price);
  const intent = classifyQuestion(text);
  if (Object.hasOwn(labels, intent) && /\d/.test(text)) return compare(text, intent, plan);
  const gap = result.recoveryGap;
  const spare = result.remainingGuiltFree;
  const safe = result.safe;
  const daily = (value) => money(Math.floor(value * 100 / 5) / 100, { decimals: 2 });
  const answers = {
    why: explain(plan, result),
    wait: balance < rent
      ? 'Waiting avoids spending ' + money(price) + ' on the phone, but rent is still ' + money(rent - balance) + ' above your balance. It’s due before payday.'
      : 'If you wait, you’ll have ' + money(safe) + ' after rent for the next five days. Recheck the price once pay arrives and you know your next bills.',
    next: balance < rent
      ? 'Even skipping the phone leaves a rent gap of ' + money(rent - balance) + '. Check the balance and rent amount first.'
      : gap
        ? 'To cover rent, the price needs to drop by at least ' + money(gap) + '. ' +
          (safe ? 'At ' + money(safe) + ', rent is covered but you have no buffer.' : 'The entire balance is needed for rent.')
        : 'Keeping the phone at ' + money(price) + ' leaves ' + money(spare) + ' after rent. Waiting instead keeps ' + money(safe) + ' available.',
    limit: safe > 0
      ? 'The most available for a phone is ' + money(safe) + ' after setting aside ' + money(rent) + ' for rent. Spending all of it leaves nothing for other costs.'
      : 'There is no room for a phone purchase. Rent is ' + money(rent) + ' and the balance is ' + money(balance) + '.',
    daily: 'Before buying the phone, ' + money(safe) + ' is available after reserving rent. That’s ' + daily(safe) + ' per day for five days. ' +
      (gap ? 'Buying it now would leave a ' + money(gap) + ' shortfall.' : 'After the phone, the daily amount falls to ' + daily(spare) + '.'),
    balance: 'The balance is ' + money(balance) + '. To try a different one, ask “What if my balance was $1,200?”',
    rent: 'Rent is ' + money(rent) + ' tomorrow. ' + explain(plan, result),
    price: 'The current phone price is ' + money(price) + '. Try “What if the phone cost $500?”',
  };
  return { text: answers[intent] ?? help, intent };
}
