import { addDays, asDay, daysBetween } from './calendar.js';
import { cents } from './forecast.js';

const dollars = value => value / 100;
const cost = value => Number.isFinite(Number(value)) ? Math.max(0, cents(value)) : 0;

// Reserve a purchase now, then bills before deposits on each day. Flexible spending
// is a daily allowance taken after confirmed deposits. Never borrow from payday.
export function projectRunway(insights, options = {}) {
  const mode = insights?.moneyMode;
  const calendar = insights?.forecast;
  const today = asDay(calendar?.today);
  const nextPayday = asDay(mode?.nextPayday);
  if (!mode || mode.status === 'setup' || mode.currentBalance == null || !today || !nextPayday) return null;
  const count = daysBetween(today, nextPayday);
  if (count < 1 || count > 366) return null;

  const dates = Array.from({ length: count }, (_, i) => ({ date: addDays(today, i), events: [] }));
  const shifts = [];
  let optionalTotal = 0, confirmedIncome = 0;
  const entries = calendar.beforePayday ?? calendar.days?.flatMap(day => day.events || []) ?? mode.breakdown ?? [];
  for (const event of entries) {
    if (event.kind === 'payday' || !asDay(event.date) || event.date >= nextPayday) continue;
    if (event.type === 'income') {
      if (!event.confirmed || event.date < today || event.cancelled) continue;
      if (event.kind === 'shift') {
        shifts.push(event);
        if (options.skipShiftId != null && event.id === options.skipShiftId) continue;
      }
      confirmedIncome += cents(event.amount);
    } else if (event.type === 'expense') {
      if (!event.essential) optionalTotal += cents(event.amount);
    } else continue;
    dates[Math.max(0, daysBetween(today, event.date))].events.push(event);
  }
  for (const day of dates) day.events.sort((a, b) => a.type.localeCompare(b.type));
  // A manual cap replaces the weekday projection, even when explicitly set to zero.
  const pattern = options.daily == null && options.pace?.model === 'weekday'
    && options.pace.nextSeven?.length === 7 ? options.pace.nextSeven.map(cost) : null;
  const daily = cost(options.daily ?? options.pace?.daily);
  const extras = dates.map((_, i) => pattern ? pattern[i % 7] : daily);
  const totalExtras = extras.reduce((sum, value) => sum + value, 0);
  const purchase = cost(options.purchase);
  const pause = Boolean(options.pauseOptional);

  function walk(amount, includeExtras, paused, details = false) {
    let balance = cents(mode.currentBalance), minimum = balance, lowestDate = today;
    let first = balance < 0 ? { date: today, gap: dollars(-balance), cause: 'Starting balance' } : null;
    let limit = Infinity;
    const days = [];
    for (const [i, day] of dates.entries()) {
      const { date } = day;
      const opening = balance;
      let low = balance, expenses = 0, income = 0;
      const debit = (price, cause) => {
        balance -= price;
        expenses += price;
        if (!first && balance < 0) first = { date, gap: dollars(-balance), cause };
        low = Math.min(low, balance);
      };
      const events = paused ? day.events.filter(e => e.type === 'income' || e.essential) : day.events;
      if (i === 0 && amount) debit(amount, 'Purchase');
      for (const event of events) {
        const value = cents(event.amount);
        if (event.type === 'expense') debit(value, event.name);
        else {
          balance += value;
          income += value;
        }
      }
      // In the zero-allowance pass, i earlier allowances must fit even at
      // today's low, and i+1 allowances must fit after today's deposits.
      if (i) limit = Math.min(limit, Math.floor(low / i));
      limit = Math.min(limit, Math.floor(balance / (i + 1)));
      const allowance = includeExtras ? extras[i] : 0;
      if (allowance) debit(allowance, 'Daily spending');
      if (low < minimum) {
        minimum = low;
        lowestDate = date;
      }
      if (details) days.push({
        date, events, opening: dollars(opening), closing: dollars(balance), low: dollars(low),
        income: dollars(income), expenses: dollars(expenses), daily: dollars(allowance),
        purchase: i === 0 ? dollars(amount) : 0,
      });
    }
    return {
      days, firstShortfall: first, gap: dollars(Math.max(0, -minimum)), lowest: dollars(minimum),
      ending: dollars(balance), lowestDate, safeDaily: minimum < 0 ? 0 : dollars(limit),
    };
  }
  const run = walk(purchase, true, pause, true);
  const noPurchase = purchase ? walk(0, true, pause) : run;
  const noOptional = pause || !optionalTotal ? run : walk(purchase, true, true);
  const fixed = totalExtras ? walk(purchase, false, pause) : run;
  const essentials = purchase || (!pause && optionalTotal) ? walk(0, false, true) : fixed;
  return {
    ...run, today, nextPayday, daysUntilPayday: count, covered: run.gap === 0, shifts, paused: pause,
    daily: dollars(Math.round(totalExtras / count)), byWeekday: Boolean(pattern), totalExtras: dollars(totalExtras),
    purchase: dollars(purchase), optionalTotal: dollars(optionalTotal),
    confirmedIncome: dollars(confirmedIncome), safeDaily: fixed.safeDaily,
    maxPurchase: Math.max(0, noPurchase.lowest),
    recovery: {
      withoutPurchaseGap: noPurchase.gap, withoutOptionalGap: noOptional.gap,
      withoutDailyGap: fixed.gap, essentialGap: essentials.gap,
      essentialDate: essentials.firstShortfall?.date ?? null,
      essentialCause: essentials.firstShortfall?.cause ?? null,
    },
  };
}

// Return just one extra in-app warning. It is a scenario, never a prediction
// that a particular shift will be cancelled.
export function runwayAlert(insights, pace, preferences = {}) {
  const { moneyMode, alerts } = insights;
  if (moneyMode.status === 'recovery') return null;
  const run = projectRunway(insights, { pace });
  if (!run) return null;
  const format = new Intl.NumberFormat('en-AU', { style: 'currency', currency: moneyMode.currency || 'AUD' });
  const money = value => format.format(value);
  if (!run.covered) {
    if (preferences.recoveryAlert === false) return null;
    const first = run.firstShortfall;
    const assumption = run.byWeekday ? 'With an estimated ' + money(run.totalExtras) + ' in extras before payday'
      : run.daily ? 'At an estimated ' + money(run.daily) + ' a day in extras' : 'With your scheduled payments';
    // A calendar alert might concern a different day, including after payday.
    if (!run.daily && alerts?.some(a => a.id === 'recoveryAlert' && a.message.includes(first.date))) return null;
    return {
      type: 'recoveryAlert', id: 'runway-gap',
      message: assumption + ', you could be ' + money(first.gap) + ' short on ' + first.date + ' (' + first.cause
        + '). The largest gap before payday is ' + money(run.gap) + '. Try a change on your dashboard.',
    };
  }
  if (preferences.lowSafeAlert === false || !run.shifts.length) return null;
  // Compare each shift with the lowest balance *after* it posts. A shift
  // cannot cure or cause a shortfall earlier that day, before deposits.
  let floor = Infinity, atRisk = null;
  for (let i = run.days.length - 1; i >= 0; i--) {
    const day = run.days[i];
    floor = Math.min(floor, day.closing);
    for (const event of day.events) {
      if (event.kind === 'shift' && event.id != null && event.amount > floor) atRisk = event;
    }
    floor = Math.min(floor, day.low);
  }
  if (!atRisk) return null;
  const loss = projectRunway(insights, { pace, skipShiftId: atRisk.id });
  if (loss.covered) return null;
  const assumption = run.byWeekday ? ' with an estimated ' + money(run.totalExtras) + ' in extras before payday'
    : run.daily ? ' at ' + money(run.daily) + ' a day in extras' : ' with scheduled costs alone';
  return {
    type: 'lowSafeAlert', id: 'runway-shift',
    message: 'Without the ' + money(atRisk.amount) + ' payment for ' + atRisk.name + ', you could be '
      + money(loss.firstShortfall.gap) + ' short on ' + loss.firstShortfall.date + assumption + '.'
      + (loss.gap > loss.firstShortfall.gap ? ' The gap could reach ' + money(loss.gap) + ' before payday.' : ''),
  };
}
