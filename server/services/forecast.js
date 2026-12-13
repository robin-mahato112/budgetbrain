import { addDays, asDay, daysBetween, localDate, occurrence } from './calendar.js';

// Keep arithmetic in integer cents. Convert to decimal currency only at response boundaries.
export const cents = (value) => Math.round(Number(value || 0) * 100);
const money = (amount) => amount / 100;
const horizons = [7, 14, 30];
const essentials = new Set(['Housing', 'Groceries', 'Transport', 'Bills', 'Insurance', 'Debt']);
const byDate = (a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type);

export function shiftEarnings({ hours, hourlyRate, multiplier = 1 }) {
  return money(Math.round(cents(hours) * cents(hourlyRate) * cents(multiplier) / 10000));
}

// Imports with a date but no time use UTC midnight. Keep the entered calendar date in any zone.
export function transactionDay(item, timezone) {
  const stamp = new Date(item.occurredAt).getTime();
  return stamp % 86400000 === 0 ? asDay(item.occurredAt) : localDate(stamp, timezone);
}

function reconcileBalance(history, plan, today, timezone) {
  const cutoff = plan?.balanceAt ? new Date(plan.balanceAt).getTime() : null;
  const cutoffDay = cutoff === null ? null : localDate(cutoff, timezone);
  let total = cents(plan?.balance);
  for (const row of history) {
    if (row.source === 'demo_balance' || row.source === 'demo_bank' || row.source === 'linked_bank') continue;
    const day = row.occurredAt ? transactionDay(row, timezone) : today;
    if (day > today) continue;
    const occurred = new Date(row.occurredAt).getTime();
    if (cutoff !== null) {
      if (day < cutoffDay) continue;
      if (day === cutoffDay) {
        const time = occurred % 86400000 === 0 ? new Date(row.createdAt || row.occurredAt).getTime() : occurred;
        if (time <= cutoff) continue;
      }
    }
    total += (row.type === 'INCOME' ? 1 : -1) * cents(row.amount);
  }
  return total;
}

// Only fictional demo data seeds a sample plan. Real posted costs are never assumed unpaid.
function demoPlan(snapshot, history, timezone) {
  const syncedAt = snapshot.createdAt || snapshot.occurredAt;
  const syncedOn = localDate(new Date(syncedAt), timezone);
  const entries = history.filter((row) => row.source === 'demo_bank');
  const payday = snapshot.description?.match(/Next payday:\s*([^.]+)/i)?.[1];
  const dayOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(payday);
  const weekOffset = (dayOfWeek - new Date(syncedOn).getUTCDay() + 7) % 7 || 7;
  const nextPayday = asDay(payday) || addDays(syncedOn, dayOfWeek < 0 ? 5 : weekOffset);
  const plan = {
    balance: snapshot.amount, balanceAt: syncedAt, nextPayday,
    payAmount: entries.find((entry) => entry.type === 'INCOME')?.amount || 0,
    confidence: 'confirmed', frequency: 'weekly',
  };
  const schedules = entries
    .filter((row) => row.type === 'EXPENSE' && essentials.has(row.category))
    .map((row, index) => ({
      id: row.id || 'demo-' + index, type: 'expense', name: row.merchant, category: row.category,
      amount: row.amount, frequency: 'weekly', essential: true, confirmed: true,
      date: addDays(syncedOn, Math.min(1 + (index % 4), Math.max(0, daysBetween(syncedOn, nextPayday) - 1))),
    }));
  return { plan, schedules };
}

function upcomingPayday(plan, today) {
  const first = asDay(plan?.nextPayday);
  if (!first) return null;
  if (first > today) return daysBetween(today, first) <= 366 ? first : null;
  // A passed payday doesn't mean cash was received. Only roll the schedule forward.
  const interval = plan.frequency === 'weekly' ? 7 : plan.frequency === 'fortnightly' ? 14 : null;
  if (interval) return addDays(today, interval - (daysBetween(first, today) % interval));
  if (plan.frequency !== 'monthly') return null;
  const monthCount = (Number(today.slice(0, 4)) - Number(first.slice(0, 4))) * 12
    + Number(today.slice(5, 7)) - Number(first.slice(5, 7));
  const candidate = occurrence(first, 'monthly', monthCount, plan.anchorDay || undefined);
  return candidate > today ? candidate : occurrence(first, 'monthly', monthCount + 1, plan.anchorDay || undefined);
}

function plannedEvents(plan, schedules, shifts, today, nextPayday) {
  const events = [];
  const through = [addDays(today, 30), nextPayday].filter(Boolean).sort().at(-1);
  const sources = [
    ...schedules.map((row) => ({ ...row, kind: 'schedule' })),
    ...shifts.filter((row) => !row.cancelled).map((row) => ({
      ...row, amount: shiftEarnings(row), category: 'Income', kind: 'shift',
      type: 'income', frequency: 'one-time',
    })),
  ];
  if (nextPayday && cents(plan?.payAmount) > 0) {
    sources.push({
      id: 'payday', kind: 'payday', name: 'Payday', category: 'Income', type: 'income',
      date: nextPayday, frequency: plan.frequency, amount: plan.payAmount,
      confirmed: plan.confidence === 'confirmed',
      anchorDay: plan.anchorDay || Number(asDay(plan.nextPayday).slice(-2)),
    });
  }
  for (const row of sources) {
    const first = asDay(row.date);
    if (!first) continue;
    for (let index = 0; ; index++) {
      const date = occurrence(first, row.frequency, index, row.anchorDay || undefined);
      if (!date || date > through) break;
      // Unsettled expenses stay due. Overdue income isn't available until it is posted.
      if (row.type === 'income' && date < today) continue;
      events.push({
        id: row.id, kind: row.kind, date, name: row.name, category: row.category,
        type: row.type, amount: money(cents(row.amount)), confirmed: row.type === 'expense' || row.confirmed === true,
        essential: row.type === 'expense' && row.essential === true,
      });
    }
  }
  // In the absence of payment times, reserve same-day bills before incoming money.
  return events.sort(byDate);
}

function calendar(balance, events, today) {
  const byDay = new Map();
  for (const event of events) {
    const key = event.date < today ? today : event.date;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(event);
  }
  let extra = 0;
  const days = Array.from({ length: 31 }, (_, offset) => {
    const date = addDays(today, offset);
    const entries = byDay.get(date) || [];
    let income = 0, expenses = 0;
    for (const entry of entries) {
      if (entry.type === 'expense') expenses += cents(entry.amount);
      else if (entry.confirmed) income += cents(entry.amount);
      else extra += cents(entry.amount);
    }
    balance += income - expenses;
    return {
      date, income: money(income), expenses: money(expenses), events: entries,
      balance: money(balance), estimatedBalance: money(balance + extra),
    };
  });
  return {
    today, days,
    horizons: horizons.map((offset) => {
      const { date, balance, estimatedBalance } = days[offset];
      return { days: offset, date, balance, estimatedBalance };
    }),
  };
}

function guardrail({ balance, today, nextPayday, events, plan, currency }) {
  const days = nextPayday ? daysBetween(today, nextPayday) : 0;
  const ready = Boolean(plan && plan.balance != null && days > 0);
  const breakdown = ready ? events.filter((e) =>
    e.date < nextPayday && (e.type === 'income' ? e.confirmed : e.essential),
  ) : [];
  let income = 0, bills = 0, lowest = balance;
  const priorities = [];
  let shortfallDate = balance < 0 ? today : null;
  const formatter = new Intl.NumberFormat('en-AU', { style: 'currency', currency });
  const display = (value) => formatter.format(money(value));
  for (const entry of breakdown) {
    if (entry.type === 'income') income += cents(entry.amount);
    else {
      bills += cents(entry.amount);
      const due = entry.date < today ? 'overdue since' : 'due';
      priorities.push(entry.name + ' · ' + display(cents(entry.amount)) + ' ' + due + ' ' + entry.date);
    }
    lowest = Math.min(lowest, balance + income - bills);
    if (lowest < 0 && !shortfallDate) shortfallDate = entry.date < today ? today : entry.date;
  }
  const projected = balance + income - bills;
  // The lowest running balance limits what can be spent today, even if later pay covers all bills.
  const available = ready ? Math.max(0, lowest) : 0;
  const gap = ready ? Math.max(0, -lowest) : 0;
  const daily = days ? Math.floor(available / days) : 0;
  const low = ready && !gap && (daily < 2500 || available < (balance + income) * 0.15);
  const status = !ready ? 'setup' : gap ? 'recovery' : low ? 'watch' : 'freedom';
  const actions = {
    setup: 'Set your balance and next payday to check purchases.',
    recovery: 'There is a ' + display(gap) + ' shortfall before payday. Review the earliest unpaid essentials first.',
    watch: 'Splitting the available money after essentials gives ' + display(daily) + ' per day before optional costs.',
    freedom: 'Up to ' + display(available) + ' is available today after planned essentials.',
  };
  const reasons = {
    setup: 'Current balance or next payday is missing.',
    recovery: 'The projected balance falls below zero before the next payday.',
    watch: 'Safe-to-spend money is low for the ' + days + ' days until payday.',
    freedom: 'The lowest projected balance covers all planned essentials before payday.',
  };
  const optional = events.filter((e) => e.type === 'expense' && !e.essential && e.date < nextPayday);
  const toReview = optional.map((e) => e.name + ' · ' + display(cents(e.amount)) + ' on ' + e.date);
  return {
    name: { setup: 'Setup Needed', recovery: 'Recovery Mode', watch: 'Watch Mode', freedom: 'Freedom Mode' }[status],
    status, message: actions[status], reasons: [reasons[status]], currency,
    holdReason: ready ? null : reasons.setup, hasBalance: plan?.balance != null,
    currentBalance: money(balance), nextPayday: nextPayday || 'Not set', daysUntilPayday: days,
    expectedIncome: money(cents(plan?.payAmount)), confirmedIncome: money(income),
    protectedMoney: money(bills), protectedMoneyMissing: !ready,
    essentialCostsBeforePayday: money(bills), upcomingBills: money(bills),
    projectedBalance: money(projected), timingBuffer: money(projected - lowest),
    guiltFreeSpending: money(available), recoveryGap: money(gap), dailySafe: money(daily),
    shortfallDate: gap ? shortfallDate : null,
    suggestedSpendingLimit: money(available), breakdown,
    survivalPriorities: gap ? [
      'First shortfall on ' + shortfallDate + '. The largest gap before payday is ' + display(gap) + '.',
      ...priorities.slice(0, 6),
      'Check unpaid income and review due dates before agreeing to new costs.',
    ] : [],
    pauseOrReduce: gap ? (toReview.length ? toReview : ['Pause new optional purchases until the gap closes.']) : [],
  };
}

function notifications(mode, events, forecast, preferences, stale) {
  const { today, days } = forecast;
  const alerts = [];
  const push = (type, message, key = type) => {
    if (preferences[type] !== false) alerts.push({ id: key, type, message });
  };
  if (mode.status === 'watch') push('lowSafeAlert', mode.message);
  if (mode.status === 'recovery') {
    push('recoveryAlert', mode.message);
  } else if (mode.hasBalance) {
    const lowDay = days.find((day) => day.balance < 0);
    if (lowDay) {
      push('recoveryAlert', 'The forecast falls below zero on ' + lowDay.date + ' with all scheduled costs and confirmed income. Review your calendar.');
    }
  }
  if (mode.daysUntilPayday > 0 && mode.daysUntilPayday <= 2) {
    push('paydayReminder', 'Next payday is ' + mode.nextPayday + '. Confirm the deposit when it arrives.');
  }
  if (stale) push('dataOutdatedReminder', 'Your last balance update is over three days old. Check the current balance.');
  for (const event of events) {
    if (event.type !== 'expense' || daysBetween(today, event.date) > 3) continue;
    const due = event.date < today ? ' was due on ' : ' is due on ';
    push('billDueReminder', event.name + due + event.date + '.', 'bill-' + event.id + '-' + event.date);
  }
  return alerts;
}

export function detectSubscriptions(history, today, timezone) {
  const merchants = new Map();
  for (const row of history) {
    if (row.type !== 'EXPENSE' || !row.merchant?.trim()) continue;
    const day = row.occurredAt ? transactionDay(row, timezone) : today;
    if (day > today || daysBetween(day, today) > 100) continue;
    const merchant = row.merchant.trim();
    const key = merchant.toLowerCase().replace(/\s+/g, ' ') + ':' + cents(row.amount);
    if (!merchants.has(key)) merchants.set(key, { merchant, amount: money(cents(row.amount)), days: new Set() });
    merchants.get(key).days.add(day);
  }
  const subscriptions = [];
  for (const { merchant, amount, days } of merchants.values()) {
    if (days.size < 2) continue;
    const sorted = [...days].sort();
    const [prev, last] = sorted.slice(-2);
    const interval = daysBetween(prev, last);
    const frequency = Math.abs(interval - 7) <= 1 ? 'weekly' : Math.abs(interval - 14) <= 1 ? 'fortnightly'
      : interval >= 26 && interval <= 33 ? 'monthly' : null;
    if (!frequency) continue;
    const anchor = Math.max(...sorted.map((day) => Number(day.slice(-2))));
    const nextDate = occurrence(last, frequency, 1, anchor);
    if (daysBetween(nextDate, today) <= 7) subscriptions.push({ merchant, amount, frequency, nextDate });
  }
  return subscriptions.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}

export function buildForecast(history, options = {}) {
  const { preferences = {}, now = new Date() } = options;
  const { timezone = 'Australia/Sydney', currency = 'AUD' } = preferences;
  const today = localDate(now, timezone);
  const snapshot = history.filter((row) => row.source === 'demo_balance')
    .sort((a, b) => new Date(b.createdAt || b.occurredAt) - new Date(a.createdAt || a.occurredAt))[0];
  const demo = snapshot && !options.plan ? demoPlan(snapshot, history, timezone) : null;
  const { plan = null, schedules = [], shifts = [] } = demo || options;
  const nextPayday = upcomingPayday(plan, today);
  const balance = reconcileBalance(history, plan, today, timezone);
  const events = plannedEvents(plan, schedules, shifts, today, nextPayday);
  const mode = guardrail({ balance, today, nextPayday, events, plan, currency });
  const forecast = {
    ...calendar(balance, events, today),
    beforePayday: nextPayday ? events.filter((event) => event.date < nextPayday) : [],
  };
  const lastUpdatedAt = plan?.balanceAt || null;
  const age = lastUpdatedAt ? now.getTime() - new Date(lastUpdatedAt).getTime() : Infinity;
  const stale = age > 72 * 3600000;
  const level = mode.status === 'setup' ? 'Not Ready' : stale ? 'Low'
    : age > 24 * 3600000 || plan?.confidence !== 'confirmed' ? 'Medium' : 'High';
  return {
    moneyMode: mode,
    moneyPressure: {
      level: { setup: 'Not Ready', recovery: 'Critical', watch: mode.dailySafe < 10 ? 'High' : 'Medium', freedom: 'Low' }[mode.status],
      reason: mode.reasons[0], action: mode.message,
    },
    confidence: { level, lastUpdatedAt, reason: mode.holdReason || (stale ? 'Check the current balance.' : 'Based on your latest balance and pay schedule.') },
    demoBank: demo ? {
      connected: true, label: 'Demo Bank Connected', lastSyncedAt: lastUpdatedAt,
      scenarioLabel: snapshot.description?.match(/^Demo (.+?) balance snapshot[.]/)?.[1] || null,
      message: 'Sample transactions and balance synced.', disclaimer: 'These are fictional transactions and bills.',
    } : {
      connected: false, label: 'No bank data connected', lastSyncedAt: null,
      message: 'Use your payday plan or connect a demo bank.', disclaimer: '',
    },
    forecast,
    alerts: notifications(mode, events, forecast, preferences, stale && Boolean(lastUpdatedAt)),
    subscriptions: detectSubscriptions(history, today, timezone),
  };
}
