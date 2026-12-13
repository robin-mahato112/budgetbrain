import { fitIntents } from '../../demo/intent.js';
import { evaluatePurchase } from '../../../server/services/purchase.js';
import { projectRunway } from '../../../server/services/runway.js';

const classify = fitIntents({
  why: ['why', 'why is that safe', 'explain safe to spend', 'why is my safe to spend so low', 'explain this number',
    'how is this calculated', 'show the maths', 'what is my balance', 'how much is protected', 'what is safe to spend'],
  forecast: ['why am I short', 'why do I have this gap', 'will I make it to payday', 'when will I run out', 'will I run out of money', 'how long will my money last',
    'when will I go negative', 'will I be short', 'when is my next payday', 'how much will I have left', 'what is my lowest balance'],
  recover: ['how can I recover', 'what should I do', 'what can I cut', 'how can I save money', 'how can I fix the shortfall', 'close the gap'],
  shift: ['what if I miss a shift', 'what if my shift is cancelled', 'if I lost a shift', 'if my shift gets canceled',
    'what if I don’t work my next shift', 'skip my shift', 'what if I lose my shift', 'if my shift falls through', 'without my shift', 'miss work'],
  bills: ['when is my next bill', 'what bills are coming up', 'show bills', 'show upcoming bills', 'what bills are due', 'which bill is next', 'show upcoming expenses', 'what do I owe before payday', 'when are my bills due'],
  spending: ['what is my highest spending category', 'where does all my money go', 'my biggest spending category', 'where did I spend the most', 'what did I spend most on', 'where is my money going',
    'my biggest expense', 'top spending category', 'how much did I spend this month', 'break down my expenses', 'my spending'],
  monthly: ['how much did I save this month', 'my income this month', 'monthly summary', 'my net savings', 'compare income and expenses'],
  daily: ['how much per day', 'what can I spend per day', 'my daily budget', 'daily limit', 'maximum daily spend', 'what if I spend # a day',
    'cap daily spending at #', 'limit myself to # per day', 'what if I spend # daily', 'daily extras of #', '# per day'],
  limit: ['how much can I spend today', 'how much can I afford', 'what is the maximum purchase', 'how much can I spend before payday'],
  purchase: ['can I afford a # phone', 'what if I spend #', 'could I buy it for #', 'can I afford #', 'a purchase of #',
    'buy a # ticket', 'what if this costs #', 'pay # today', 'what if the price is #', 'spend # on groceries'],
  other: ['what if my hours are cut', 'what is the weather', 'how much is bitcoin', 'tell me a joke', 'what stock should I buy', 'get a loan', 'invest my money'],
});

export const currencyOf = insights => insights.moneyMode?.currency || insights.preferences?.currency || 'AUD';
export const formatter = insights => new Intl.NumberFormat('en-AU', {
  style: 'currency', currency: currencyOf(insights), minimumFractionDigits: 2, maximumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger',
}).format;
const date = day => new Date(day + 'T00:00:00Z').toLocaleDateString('en-AU', {
  day: 'numeric', month: 'short', timeZone: 'UTC',
});
const setup = 'Set a balance and a future payday to check this against your plan.';

// These explanations use the dashboard's essentials-only calculations. Local
// explanations use no provider quota and never send account details anywhere.
export function explainSafe(insights) {
  const mode = insights.moneyMode;
  if (!mode || mode.status === 'setup') return { explanation: setup, usage: null };
  const money = formatter(insights);
  const buffer = mode.timingBuffer > 0
    ? ' Another ' + money(mode.timingBuffer) + ' is unavailable until deposits arrive.' : '';
  const outcome = mode.recoveryGap > 0
    ? 'Your largest gap before payday is ' + money(mode.recoveryGap) + '.'
    : 'That leaves ' + money(mode.guiltFreeSpending) + ' before optional costs and daily extras.';
  return {
    explanation: 'You have ' + money(mode.currentBalance) + ' now and ' + money(mode.confirmedIncome) +
      ' in confirmed pay before payday. Essentials use ' + money(mode.protectedMoney) + '.' + buffer + ' ' + outcome,
    usage: null,
  };
}

export function explainPurchase(insights, amount) {
  const mode = insights.moneyMode;
  if (!mode || mode.status === 'setup') return { explanation: setup, usage: null };
  const result = evaluatePurchase(insights, { amount });
  if (!result.ok) return { explanation: result.message, usage: null };
  const money = formatter(insights);
  const before = mode.recoveryGap > 0 ? 'You’re already ' + money(mode.recoveryGap) + ' short before payday.'
    : 'After protecting ' + money(mode.protectedMoney) + ' in essentials, you have ' + money(mode.guiltFreeSpending) + ' available.';
  const after = result.affordable ? money(result.remainingGuiltFree) + ' left before optional costs.'
    : 'a ' + money(result.recoveryGap) + ' shortfall before payday.';
  let explanation = before + ' Spending ' + money(amount) + ' today would leave ' + after;
  const run = projectRunway(insights, { pace: insights.pace, purchase: amount });
  if (run?.optionalTotal || run?.totalExtras) {
    const extras = [
      run.optionalTotal && money(run.optionalTotal) + ' in optional costs',
      run.totalExtras && money(run.totalExtras) + ' in estimated extras',
    ].filter(Boolean);
    explanation += ' Including ' + extras.join(' and ') + ', the forecast shows ' +
      (run.covered ? money(run.ending) + ' left at payday.' : 'a peak gap of ' + money(run.gap) + '.');
  }
  return { explanation, usage: null };
}

// Accept one absolute amount in the account currency. Never let a classifier
// turn a relative change, a date, or hours worked into a purchase.
function readAmount(text, currency, daily) {
  const numbers = text.match(/[.,]?\d[\d,.]*/g) ?? [];
  const literal = numbers[0]?.replace(/[,.]$/, '');
  if (numbers.length !== 1 || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(literal)) return null;
  if (/[-+−%]|\d\s*[km]\b|\b(?:more|less|extra|by|off|cheaper|plus|minus|hours?|hrs?|weeks?|months?|days|shift|rent|balance|salary|income|earn|bill)\b/i.test(text)) return null;
  if (daily !== /\b(?:daily|(?:per|each|every|a) day)\b/i.test(text)) return null;
  const symbols = new Intl.NumberFormat('en-AU', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
    .formatToParts(0).find(piece => piece.type === 'currency').value;
  if ((text.match(/\p{Sc}/gu) ?? []).some(symbol => !symbols.includes(symbol))) return null;
  if ((text.match(/\b(?:AUD|USD|NZD|CAD|EUR|GBP|INR|JPY|CNY)\b/gi) ?? []).some(code => code.toUpperCase() !== currency)) return null;
  const amount = Number(literal.replaceAll(',', ''));
  return amount <= 100000000 && (daily || amount > 0) ? amount : null;
}

function outlook(run, money, intro = '') {
  const { firstShortfall: first, gap, ending, lowest, lowestDate } = run;
  const title = first ? money(gap) + ' short at the lowest point' : money(ending) + ' left at payday';
  const detail = first ? 'The first gap is ' + money(first.gap) + ' on ' + date(first.date) + ' (' + first.cause + ').'
    : 'Your lowest balance is ' + money(lowest) + ' on ' + date(lowestDate) + '.' + (lowest === 0 ? ' There’s no buffer.' : '');
  return { title, text: intro + detail, short: !!first };
}

function dailyLimit(run, money) {
  const gap = run.recovery.withoutDailyGap;
  if (gap) return { title: money(gap) + ' short even without extras', short: true,
    text: 'Daily cuts alone won’t cover the gap. Review upcoming bills and the dates of confirmed payments.' };
  return { title: money(run.safeDaily) + ' per day',
    text: 'That’s the most you could spend evenly on extras until ' + date(run.nextPayday) +
      ' while covering all scheduled costs. This replaces any estimated spending pattern.' };
}

export function answerBudget(question, insights, run, shiftId) {
  const money = formatter(insights);
  const currency = currencyOf(insights);
  const text = question.trim().replace(/\/day\b/gi, ' per day')
    .replace(/\b(US|AU|NZ|CA)\$/gi, (_, code) => code + 'D ');
  const intent = classify(text);
  const help = { title: 'Try one short question', text: 'Ask “What bills are due?” or “What can I spend per day?” For a preview, use one total in ' + currency + '.' };
  if (/\d/.test(text) && !['purchase', 'daily'].includes(intent)) return help;
  if (intent === 'spending') {
    const top = insights.topSpendingCategory;
    if (!insights.monthlyExpenses) return { title: 'No expenses recorded this month', text: 'Log a purchase to see which categories take the most.' };
    if (!top?.amount) return { title: money(insights.monthlyExpenses) + ' spent this month', text: 'Categorise your transactions to see your biggest spending category.' };
    return { title: top.category + ' · ' + money(top.amount),
      text: 'Your largest categorised spend accounts for ' + top.share + '% of ' + money(insights.monthlyExpenses) + ' in expenses this month.' +
        (insights.needsReviewTransactions ? ' Some entries still need review.' : '') };
  }
  if (intent === 'monthly') {
    if (!insights.monthlyIncome && !insights.monthlyExpenses) return { title: 'No income or expenses recorded', text: 'Add transactions to compare this month’s income with expenses.' };
    return { title: money(insights.netSavings) + ' net this month',
      text: 'Recorded income is ' + money(insights.monthlyIncome) + ' and expenses are ' + money(insights.monthlyExpenses) + '.' };
  }
  if (!run) return { title: 'Finish payday setup', text: setup };
  if (intent === 'why') return { title: 'How Safe to Spend works', text: explainSafe(insights).explanation };
  if (intent === 'bills') {
    const items = run.days.flatMap(day => day.events.filter(event => event.type === 'expense'));
    return { title: items.length ? 'Next scheduled costs' : 'No costs scheduled before payday',
      text: items.length ? items.slice(0, 3).map(item => item.name + ' · ' + money(item.amount) +
        (item.date < run.today ? ' overdue since ' : ' due ') + date(item.date)).join(' / ') +
        (items.length > 3 ? '. See Planner for all ' + items.length + '.' : '.') : 'Check that your upcoming essentials are up to date.' };
  }
  const preview = patch => projectRunway(insights, { pace: insights.pace, ...patch });
  if (intent === 'shift') {
    const shifts = run.shifts.filter(shift => shift.id != null);
    if (!shifts.length) return { title: 'No confirmed shifts before payday',
      text: 'Only confirmed shift pay due before payday is included. Cancelled shifts are already excluded.' };
    const shift = shifts.length === 1 ? shifts[0] : shifts.find(item => String(item.id) === shiftId);
    const answer = shift ? outlook(preview({ skipShiftId: shift.id }), money,
      'Missing this shift removes ' + money(shift.amount) + ' from ' + shift.name + ' on ' + date(shift.date) + '. ')
      : { title: 'Which shift could you miss?', text: 'Choose one confirmed shift below to preview the change.' };
    return { ...answer, shifts };
  }
  if (intent === 'limit') return run.covered
    ? { title: money(run.maxPurchase) + ' for a purchase today', text: 'This leaves room for scheduled costs and ' + money(run.totalExtras) + ' in extras before payday.' }
    : outlook(run, money, 'There’s already a shortfall without a purchase. ');
  if (intent === 'recover' && run.recovery.withoutDailyGap > 0) {
    const { essentialGap, essentialCause, essentialDate } = run.recovery;
    if (essentialGap) return { title: money(essentialGap) + ' short on essentials alone', short: true,
      text: 'Even without optional costs or daily extras, the first gap comes on ' + date(essentialDate) + ' (' + essentialCause + '). Review payment dates in Planner.' };
    return outlook(preview({ pauseOptional: true, daily: 0 }), money, 'Pausing ' + money(run.optionalTotal) + ' in optional costs and setting extras to zero closes the gap. ');
  }
  if (intent === 'forecast') return outlook(run, money, 'Payday is ' + date(run.nextPayday) + '. ');
  if (intent === 'recover' || (intent === 'daily' && !/\d/.test(text))) return dailyLimit(run, money);
  if (intent === 'daily' || intent === 'purchase') {
    const amount = readAmount(text.replace(/\band (?:still )?(?:pay|cover) (?:my )?rent\??$/i, ''), currency, intent === 'daily');
    if (amount === null) return help;
    return intent === 'daily'
      ? outlook(preview({ daily: amount }), money, 'This replaces your extras with a flat ' + money(amount) + ' per day. ')
      : outlook(preview({ purchase: amount }), money, 'This includes a ' + money(amount) + ' purchase today. ');
  }
  return help;
}
