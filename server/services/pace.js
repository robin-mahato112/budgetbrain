import { addDays, asDay, daysBetween } from './calendar.js';
import { cents, detectSubscriptions, transactionDay } from './forecast.js';

// Unknown or mixed categories may include bills. Only learn from explicit flexible spending.
const flexible = new Set(['dining', 'entertainment', 'shopping', 'leisure', 'hobbies']);
const excludedSources = new Set(['demo_balance', 'scheduled', 'subscription']);
const key = (name, amount) => String(name).trim().toLowerCase().replace(/\s+/g, ' ') + ':' + cents(amount);
const dollars = (amount) => Math.round(amount) / 100;

function postedExpenses(history, today, timezone) {
  const rows = [];
  for (const row of history) {
    if (row.type !== 'EXPENSE' || row.essential || row.scheduled || row.scheduleId || row.pending || row.subscription
      || excludedSources.has(row.source) || (row.status && row.status.toLowerCase() !== 'posted')) continue;
    const amount = cents(row.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) continue;
    const day = row.day ? asDay(row.day) : row.occurredAt && Number.isFinite(+new Date(row.occurredAt))
      ? transactionDay(row, timezone) : null;
    if (!day || day >= today) continue;
    rows.push({ type: row.type, amount: amount / 100, merchant: row.merchant,
      category: String(row.category).trim().toLowerCase(), occurredAt: day });
  }
  return rows;
}

function dailyTotals(rows, end, limit, schedules, timezone) {
  const reserved = new Set(schedules.filter((s) => s.type === 'expense').map((s) => key(s.name, s.amount)));
  for (const item of detectSubscriptions(rows, end, timezone)) reserved.add(key(item.merchant, item.amount));
  const start = addDays(end, -limit);
  const totals = new Map();
  let first = end;
  for (const row of rows) {
    const day = row.occurredAt;
    if (day < start || !flexible.has(row.category) || reserved.has(key(row.merchant, row.amount))) continue;
    if (day < first) first = day;
    totals.set(day, (totals.get(day) || 0) + cents(row.amount));
  }
  // Count no-spend days inside the observed span, never before the first purchase.
  return Array.from({ length: daysBetween(first, end) }, (_, i) => totals.get(addDays(first, i)) || 0);
}

// Weekday regression with one observation of shrinkage toward the overall daily mean.
// The last seven training dates line up with the next seven weekdays, including across DST.
function fit(days) {
  const mean = days.reduce((total, value) => total + value, 0) / days.length;
  const weekday = Array.from({ length: 7 }, (_, offset) => {
    let sum = mean, count = 1;
    for (let i = days.length - 7 + offset; i >= 0; i -= 7) {
      sum += days[i];
      count++;
    }
    return sum / count;
  });
  return { weekday, mean: Array(7).fill(mean) };
}

export function estimatePace(history, { today, timezone = 'Australia/Sydney', schedules = [] }) {
  const rows = postedExpenses(history, today, timezone);
  const days = dailyTotals(rows, today, 42, schedules, timezone);
  const sampleDays = days.length;
  const activeDays = days.filter(Boolean).length;
  const insufficient = (reason) => ({
    daily: null, sampleDays, activeDays, confidence: 'insufficient', model: null,
    mae: null, baselineMae: null, nextSeven: [], reason,
  });
  if (sampleDays < 21 || activeDays < 6) return insufficient('Need three weeks of history with flexible spending on at least six days.');
  const actual = days.slice(-7);
  if (!actual.some(Boolean)) return insufficient('No flexible spending recorded in the past seven complete days.');
  const activeWeeks = new Set();
  days.forEach((value, i) => { if (value) activeWeeks.add(Math.floor((sampleDays - i - 1) / 7)); });
  if (activeWeeks.size < 3) return insufficient('Need flexible spending recorded in at least three different weeks.');

  // Re-detect subscriptions at the cutoff so the held-out week cannot influence the fit.
  const cutoff = addDays(today, -7);
  const training = dailyTotals(rows.filter((row) => row.occurredAt < cutoff), cutoff, 35, schedules, timezone);
  if (training.length < 14 || training.filter(Boolean).length < 4) return insufficient('Need more flexible spending history before the last seven days.');
  const validation = fit(training);
  const error = (predicted) => actual.reduce((sum, value, i) => sum + Math.abs(value - predicted[i]), 0) / 7;
  const baseline = error(validation.mean);
  const model = error(validation.weekday) < baseline * 0.95 ? 'weekday' : 'mean';
  const mae = error(validation[model]);
  const prediction = fit(days);
  const nextSeven = prediction[model].map(dollars);
  // A coverage and error indicator, not a statistical probability.
  const reliable = sampleDays >= 28 && activeDays >= sampleDays / 2
    && activeWeeks.size >= Math.floor(sampleDays / 7) && mae <= prediction.mean[0] / 2;
  return {
    daily: nextSeven[0], sampleDays, activeDays, confidence: reliable ? 'medium' : 'low', model,
    mae: dollars(mae), baselineMae: dollars(baseline), reason: null, nextSeven,
  };
}
