import { formatCurrency } from '../src/utils/formatCurrency.js';
import { fitIntents } from './intent.js';
import { LIMITS } from './payday.js';

// Only the question type is inferred. Both the preview and the main view use
// the same dated cash flows, including the order of bills and shift income.
const classify = fitIntents({
  outlook: [
    'will I make it to payday', 'am I on track', 'when will I run out', 'why am I short',
    'how do I survive to payday', 'will I go broke', 'when do I hit zero', 'how long will my money last', 'will I go negative', 'can I cover rent', 'what is my lowest balance',
    'which day will I run out of money', 'when is the first shortfall', 'what is left before payday',
    'how much will I be short', 'explain the forecast', 'explain the result', 'where is the gap',
  ],
  payday: ['how long until payday', 'when is payday', 'when do I get paid', 'how many days until payday'],
  rentDue: ['how much is my rent', 'when is rent due', 'when must I pay rent', 'when do I pay rent'],
  recover: [
    'what are my options', 'how can I recover', 'help me recover', 'how do I fix this', 'what should I do',
    'how can I close the gap', 'help me get back on track', 'make a recovery plan',
    'what could I change', 'how can I save money', 'how do I avoid a shortfall', 'what can I cut',
  ],
  cancel: [
    'what if my shift is cancelled', 'if my shift gets canceled', 'what if I lose my shift',
    'what if I miss a shift', 'if I missed my shift', 'if my shift was lost', 'skip the shift', 'if I lose work', 'without my shift', 'no shift',
    'what if I don’t work', 'what if I miss work', 'will I be ok if I miss work', 'if my shift disappears', 'what if my shift falls through', 'my shift gets cut',
  ],
  restore: ['put my shift back', 'restore my shift', 'my shift is back on', 'what if I keep my shift', 'if my shift goes ahead'],
  income: ['my shift pay', 'when is my shift', 'how much is my shift worth', 'when does my shift get paid', 'what does the shift pay', 'how much do I earn', 'how much income is coming in', 'what if I work my shift'],
  pause: ['pause optional spending', 'skip optional costs', 'cut extras', 'pause subscriptions', 'drop optional expenses', 'cut out optional expenses', 'pause subscription'],
  wait: ['wait until payday', 'what if I wait', 'skip the purchase', 'delay the purchase', 'hold off buying it'],
  daily: [
    'what can I spend per day', 'how much can I safely spend each day', 'daily limit', 'daily budget',
    'daily spending', 'safe daily spend until payday', 'spend # a day', 'pay # a day', 'afford # per day', '# daily', 'limit myself to # daily',
  ],
  limit: ['how much can I spend before payday', 'what can I spend before payday', 'how much can I spend today', 'how much can I afford', 'maximum safe purchase', 'phone budget', 'how expensive a phone can I buy'],
  purchase: ['can I cover a # purchase', 'can I afford a # phone', 'what if I spend #', 'buy it for #', 'purchase of #', 'can I afford #', 'can I afford to buy #', 'what if the phone cost #', 'pay # today'],
  hours: ['what if I work # hours', 'my shift is # hours', 'only # hours', '# hour shift', 'work # hrs'],
  rate: ['my hourly rate is #', 'earn # per hour', 'paid # an hour', 'what if I make # an hour'],
  bill: ['my utilities cost #', 'what if the bill is #', 'pay # for utilities'],
  balance: ['what if I only have #', 'my balance is #', 'start with #', '# in my account', 'have # in the bank'],
  rent: ['what if rent is #', 'pay # for rent', 'my rent goes up to #'],
  other: ['what is the weather', 'what time is it', 'how much is bitcoin', 'invest my money', 'take a loan', 'what phone should I buy', 'tell me a joke'],
});

const money = value => formatCurrency(value, { decimals: Number.isInteger(value) ? 0 : 2 });
const help = 'Try “What can I spend per day?”, “What if I work 3 hours?” or “Can I afford a $650 phone?”';
const date = day => new Date(day + 'T00:00:00Z').toLocaleDateString('en-AU', {
  day: 'numeric', month: 'short', timeZone: 'UTC',
});

function outlook({ firstShortfall: first, lowest, lowestDate, gap, ending }) {
  if (!first) {
    const floor = lowest < ending ? ' Your balance drops to ' + money(lowest) + ' on ' + date(lowestDate) + '.' : '';
    if (ending === 0) return 'You reach payday with $0 left and no buffer.';
    return 'You reach payday with ' + money(ending) + ' left.' + floor;
  }
  const peak = gap > first.gap ? ' The gap grows to ' + money(gap) + ' before payday.' : '';
  return 'You first fall ' + money(first.gap) + ' short on ' + date(first.date) + ' (' + first.cause + ').' + peak;
}

function dailyLimit(result) {
  const gap = result.recovery.withoutDailyGap;
  if (gap) return 'Even with $0 in daily spending, there’s a ' + money(gap) + ' gap before payday.';
  return 'You can spend up to ' + money(result.safeDaily) + ' per day until ' + date(result.nextPayday) +
    ' after setting aside the other costs.';
}

function preview({ plan, result, simulate }, patch, intro, label) {
  const key = Object.keys(patch)[0];
  if (patch[key] === plan[key]) return { text: 'That’s already in your plan. ' + outlook(result) };
  const trial = simulate(patch);
  const summary = typeof intro === 'function' ? intro(trial) : intro;
  return { text: summary + ' ' + outlook(trial), patch, label };
}

function recover(context) {
  const { result } = context;
  if (result.covered) return { text: 'The current plan covers every day. ' + dailyLimit(result) };

  // Minimise the remaining gap in one step. Preserve the daily allowance
  // if removing a purchase or subscription would work just as well.
  const r = result.recovery;
  const options = [
    [r.withoutPurchaseGap, { purchase: 0 }, 'Wait until payday to buy it.', 'Remove purchase'],
    [r.withoutOptionalGap, { paused: true }, 'Pause the ' + money(result.optionalTotal) + ' subscription.', 'Pause optional costs'],
    [r.withoutDailyGap, { daily: result.safeDaily }, 'Set daily spending to ' + money(result.safeDaily) + '.', 'Use ' + money(result.safeDaily) + ' per day'],
  ];
  const [remaining, patch, intro, label] = options.sort(([a], [b]) => a - b)[0];
  if (remaining < result.gap) return preview(context, patch, intro, label);
  return { text: 'Even with just essentials, you need up to ' + money(r.essentialGap) +
    ' more before payday. Check the timing of ' + r.essentialCause + ' on ' + date(r.essentialDate) + ' against your incoming pay.' };
}

function tip(context) {
  const { plan, result, simulate } = context;
  if (!result.covered) return recover(context);
  if (!plan.cancelled && result.confirmedIncome > 0) {
    const alternative = simulate({ cancelled: true });
    if (!alternative.covered) {
      const action = alternative.recovery.withoutDailyGap ? dailyLimit(alternative) :
        'To avoid it, keep spending to ' + money(alternative.safeDaily) + ' per day.';
      return { text: 'Losing your shift would leave a ' + money(alternative.gap) +
        ' gap before payday. ' + action, patch: { cancelled: true }, label: 'Try without shift' };
    }
  }
  return { text: dailyLimit(result) };
}

// The model identifies a field, but never supplies the new value. Only a
// single absolute amount in the same range as the form can be previewed.
const invalidChange = 'Give one new total at a time, with up to two decimal places. ' + help;
const relative = /[-+−%£€]|\b(?:up|down)\s+\$?\d|\d\s*[km]\b|\b(?:less|extra|more|another|by|off|cheaper|higher|lower|plus|minus|instead of|usd|eur|gbp)\b/i;
const toggle = /\b(?:cancel\w*|skip|pause|restore|miss|lose|without|drop)\b/gi;
const amount = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/;
const rateUnit = /\b(?:hourly|rate|per hour|an hour)\b|\/hour\b/i;

function compare(text, intent, context) {
  const numbers = text.match(/[.,]?\d[\d,.]*/g) ?? [];
  const literal = numbers[0]?.replace(/[,.]$/, '');
  if (numbers.length !== 1 || !amount.test(literal) || relative.test(text) || text.match(toggle)) {
    return { text: invalidChange };
  }
  const value = Number(literal.replaceAll(',', ''));
  if (value > LIMITS[intent]) return { text: 'The demo limit is ' +
    (intent === 'hours' ? LIMITS.hours + ' hours.' : money(LIMITS[intent]) + ' for this amount.') };

  const { plan } = context;
  const daily = /\b(?:daily|(?:a|per|each|every) day)\b/i.test(text);
  if (daily !== (intent === 'daily')) return { text: help };
  if (/\b(?:weeks?|months?|days|salary|income)\b/i.test(text)) return { text: help };
  const hasTime = /\b(?:hours?|shift|hourly|rate)\b/i.test(text);
  if (hasTime && !['rate', 'hours'].includes(intent)) return { text: help };
  if (intent === 'hours' || intent === 'rate') {
    if (plan.cancelled) return { text: 'This shift is cancelled, so its pay is excluded. Restore the shift before changing it.' };
    if (intent === 'hours' && (!/\bhours?\b/i.test(text) || /\$|\b(?:aud|dollars?)\b/i.test(text) || rateUnit.test(text))) return { text: help };
    if (intent === 'rate' && !rateUnit.test(text)) return { text: help };
    const units = intent === 'hours' ? value + (value === 1 ? ' hour' : ' hours') : money(value) + ' per hour';
    return preview(context, { [intent]: value }, trial =>
      'At ' + units + ', the shift pays ' + money(trial.confirmedIncome) + ' before payday.', 'Use ' + units);
  }
  if (/\b(?:earn|wage)\b/i.test(text)) return { text: help };
  const total = money(value);
  switch (intent) {
    case 'purchase': return preview(context, { purchase: value }, 'Today’s purchase would be ' + total + '.', 'Use ' + total + ' purchase');
    case 'rent': return preview(context, { rent: value }, 'Rent would be ' + total + '.', 'Use ' + total + ' rent');
    case 'balance': return preview(context, { balance: value }, 'You’d start with ' + total + '.', 'Use ' + total + ' balance');
    case 'bill': return preview(context, { bill: value }, 'Utilities would cost ' + total + '.', 'Use ' + total + ' bill');
    case 'daily': return preview(context, { daily: value }, 'You’d spend ' + total + ' per day.', 'Use ' + total + ' per day');
    default: return { text: help };
  }
}

export function answerCoach(question, context) {
  const { plan, result } = context;
  if (typeof question !== 'string' || question.length > 300) return { text: help };
  const text = question.trim()
    .replace(/\/day\b/gi, ' per day').replace(/\/(?:h|hr|hour)\b/gi, ' per hour')
    .replace(/(\d)[ -]?(?:hrs?|h|hours?)\b/gi, '$1 hours');
  if (!text) return tip(context);
  if ((text.match(toggle) ?? []).length > 1) return { text: invalidChange };
  if (/\b(?:not|don[’']?t|never)\b.*\b(?:lose|miss|cancel\w*|skip|pause)\b/i.test(text)) return { text: help };
  const intent = classify(text);
  if (/\d/.test(text)) return compare(text, intent, context);
  switch (intent) {
    case 'payday': return { text: 'Payday is ' + date(result.nextPayday) + ', in ' + result.daysUntilPayday + ' days.' };
    case 'rentDue': {
      const rent = result.days.flatMap(day => day.events).find(event => event.id === 'rent');
      return { text: rent ? 'Rent of ' + money(rent.amount) + ' is due on ' + date(rent.date) + '.' : 'No rent is due before payday.' };
    }
    case 'recover': return recover(context);
    case 'daily': return { text: dailyLimit(result) };
    case 'limit': return { text: result.recovery.withoutPurchaseGap
      ? 'You’re still ' + money(result.recovery.withoutPurchaseGap) + ' short without a purchase.'
      : 'Your maximum one-off purchase today is ' + money(result.maxPurchase) + ' at ' + money(result.daily) + ' per day.' };
    case 'cancel': return preview(context, { cancelled: true }, result.confirmedIncome
      ? 'You’d lose ' + money(result.confirmedIncome) + ' in shift pay.'
      : 'There’s no shift pay in this forecast.', 'Try without shift');
    case 'restore': return preview(context, { cancelled: false }, trial => 'Restoring your shift brings in ' + money(trial.confirmedIncome) + ' before payday.', 'Restore shift');
    case 'income': {
      if (plan.cancelled) return { text: 'Your shift is cancelled. Its pay is excluded.' };
      const shift = result.shifts[0];
      return { text: shift ? 'Your shift brings in ' + money(shift.amount) + ' on ' + date(shift.date) + '.' :
        'Your shift is paid on or after payday, so it’s excluded.' };
    }
    case 'pause': return preview(context, { paused: true }, 'You’d skip ' + money(result.optionalTotal) + ' in optional costs.', 'Pause optional costs');
    case 'wait': return preview(context, { purchase: 0 }, 'You’d skip today’s purchase.', 'Remove purchase');
    case 'outlook': return { text: outlook(result) };
    default: return { text: help };
  }
}
