import { asDay, daysBetween, localDate, occurrence } from '../../../server/services/calendar.js';
import { shiftEarnings } from '../../../server/services/forecast.js';
import { preferencesFor } from '../../../server/services/preferences.js';

const cadences = ['weekly', 'fortnightly', 'monthly'];
const missing = 'This planned item no longer exists.';
const cancelled = 'Restore this shift before editing it or recording a payment.';
const unsupported = 'Unsupported planning action.';

function check(valid, message) {
  if (!valid) throw new Error(message);
}

function fields(data, names) {
  const valid = data && typeof data === 'object' && !Array.isArray(data)
    && Object.keys(data).length === names.length && names.every((key) => Object.hasOwn(data, key));
  check(valid, 'Check the required planning fields.');
}

function precise(value, min = 0.01, max = 100000000) {
  return Number.isFinite(value) && value >= min && value <= max && Math.round(value * 100) / 100 === value;
}

function validDate(value) {
  return typeof value === 'string' && asDay(value) === value;
}

function checkDate(value, today, payday = false) {
  check(validDate(value) && Math.abs(daysBetween(today, value)) <= 366 && !(payday && value < today),
    'Choose a date within one year. Your next payday must be today or later.');
}

// Keep the original day when editing a recurring entry that was clamped in a shorter month.
function anchor(date, frequency, previous) {
  return previous?.frequency === frequency && (previous.date ?? previous.nextPayday) === date && previous.anchorDay
    ? previous.anchorDay : Number(date.slice(-2));
}

function savePlan(state, data, today, now) {
  fields(data, ['balance', 'nextPayday', 'payAmount', 'frequency', 'confidence']);
  checkDate(data.nextPayday, today, true);
  check(precise(data.balance, -100000000) && precise(data.payAmount, 0),
    'Enter a valid balance and a non-negative payday amount with at most two decimal places.');
  check(cadences.includes(data.frequency) && ['confirmed', 'expected', 'uncertain'].includes(data.confidence),
    'Choose a pay frequency and income confidence.');
  state.plan = {
    ...data, balanceAt: now.toISOString(), anchorDay: anchor(data.nextPayday, data.frequency, state.plan),
  };
  return { saved: true };
}

function saveItem(rows, isShift, previous, data, today) {
  fields(data, isShift
    ? ['name', 'date', 'confirmed', 'hours', 'hourlyRate', 'multiplier']
    : ['name', 'date', 'confirmed', 'type', 'amount', 'category', 'essential', 'frequency']);
  checkDate(data.date, today);
  check(typeof data.name === 'string' && data.name.trim().length >= 2 && data.name.trim().length <= 100,
    'Enter a name with 2 to 100 characters.');
  check(typeof data.confirmed === 'boolean', 'Choose whether this payment is confirmed.');
  const item = { ...data, name: data.name.trim() };
  if (isShift) {
    check(!previous?.cancelled, cancelled);
    check(precise(data.hours, 0.01, 24) && precise(data.hourlyRate, 0.01, 100000) && precise(data.multiplier, 0.01, 10),
      'Check the paid hours, hourly rate and multiplier.');
    check(shiftEarnings(item) > 0, 'Enter a shift worth at least one cent.');
    item.cancelled = false;
  } else {
    check(precise(data.amount), 'Enter a positive amount with at most two decimal places.');
    check(['income', 'expense'].includes(data.type) && typeof data.essential === 'boolean', 'Check the payment type.');
    check(data.frequency === 'one-time' || cadences.includes(data.frequency), 'Choose a payment frequency.');
    check(typeof data.category === 'string' && data.category.trim() && data.category.trim().length <= 80,
      'Choose a valid payment category.');
    item.category = data.category.trim();
    item.anchorDay = anchor(data.date, data.frequency, previous);
  }
  if (previous) Object.assign(previous, item);
  else rows.push({ ...item, id: crypto.randomUUID() });
  return { saved: true };
}

function checkExpectedDate(expected, due) {
  check(validDate(expected) && expected === due, 'This item changed. Refresh the page and check the next payment.');
}

function settle(state, collection, row, data, today, now) {
  fields(data, ['expectedDate']);
  check(row, missing);
  check(!row.cancelled, cancelled);
  const main = collection === 'plan';
  const due = main ? row.nextPayday : row.date;
  checkExpectedDate(data.expectedDate, due);
  check(!main || due <= today, 'Wait for your payday before recording this deposit.');
  const amount = collection === 'shifts' ? shiftEarnings(row) : main ? row.payAmount : row.amount;
  check(Number.isFinite(amount) && amount > 0, 'Enter a payment amount first.');
  const anchorDay = row.anchorDay ?? Number(due.slice(-2));
  const next = occurrence(due, row.frequency, 1, anchorDay);
  check(!main || next, 'Choose a pay frequency.');
  const expense = row.type === 'expense';
  // A payment immediately following a balance snapshot must be strictly after its cutoff.
  const stamp = now.toISOString();
  const timestamp = stamp === state.plan?.balanceAt ? new Date(now.getTime() + 1).toISOString() : stamp;
  state.transactions.unshift({
    id: crypto.randomUUID(), occurredAt: timestamp, createdAt: timestamp, source: 'manual',
    amount, merchant: row.name || 'Payday', description: null, category: expense ? row.category : 'Income',
    type: expense ? 'EXPENSE' : 'INCOME',
  });
  if (main) Object.assign(row, { nextPayday: next, anchorDay });
  else if (next) Object.assign(row, { date: next, anchorDay });
  else state[collection].splice(state[collection].indexOf(row), 1);
  return { settled: true, next, recorded: true };
}

// The caller owns the local transaction. No reads or writes outside this snapshot.
export function planning(state, method, path, data, now = new Date()) {
  const today = localDate(now, preferencesFor(state).timezone);
  if (method === 'PATCH' && path === '/api/finance/plan') return savePlan(state, data, today, now);
  if (method === 'POST' && path === '/api/finance/plan/settle') return settle(state, 'plan', state.plan, data, today, now);

  const route = /^\/api\/finance\/(shifts|schedules)(?:\/([^/]+)(?:\/(status|settle))?)?$/.exec(path);
  check(route, unsupported);
  const [, collection, id, action] = route;
  const rows = state[collection];
  const isShift = collection === 'shifts';
  if (!id) {
    check(method === 'POST', unsupported);
    return saveItem(rows, isShift, null, data, today);
  }
  const row = rows.find((entry) => entry.id === id);
  check(row, missing);
  if (action === 'status') {
    check(isShift && method === 'PATCH', unsupported);
    fields(data, ['expectedDate', 'cancelled']);
    check(typeof data.cancelled === 'boolean', 'Choose a valid shift status.');
    checkExpectedDate(data.expectedDate, row.date);
    row.cancelled = data.cancelled;
    return { cancelled: row.cancelled };
  }
  if (action === 'settle') {
    check(method === 'POST', unsupported);
    return settle(state, collection, row, data, today, now);
  }
  if (method === 'PATCH') return saveItem(rows, isShift, row, data, today);
  check(method === 'DELETE', unsupported);
  rows.splice(rows.indexOf(row), 1);
  return { removed: true };
}
