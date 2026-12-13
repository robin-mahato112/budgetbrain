import { AppError } from '../lib/errors.js';
import { asDay, localDate } from './calendar.js';
import { cleanCategory } from './csv.js';

export const targetMonth = (timezone = 'Australia/Sydney', now = new Date()) =>
  localDate(now, timezone).slice(0, 7) + '-01';

export function ensurePersonalTargets(demo) {
  if (demo) throw new AppError(409, 'DEMO_ACTIVE', 'Disconnect the demo bank before changing your personal goals and limits.');
}

export function ensureUniqueLimit(rows, category, id) {
  if (rows.some(item => item.id !== id && item.category.trim().toLowerCase() === category.toLowerCase())) {
    throw new AppError(409, 'DUPLICATE_BUDGET', 'This category already has a limit for this month. Edit the existing limit.');
  }
}

function check(condition, message) {
  if (!condition) throw new AppError(400, 'INVALID_TARGET', message);
}

const fields = {
  budgets: ['category', 'limit', 'month'],
  goals: ['name', 'target', 'current', 'monthly', 'deadline'],
  debts: ['name', 'balance', 'annualRate', 'minimumPayment'],
};

// Use the same field whitelist, calendar dates and decimal checks in both storage modes.
export function validateTarget(kind, data, month, editing = false) {
  check(data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length
    && Object.keys(data).every(key => fields[kind].includes(key)), 'Check the fields for this item.');
  const result = { ...data };
  if (!editing && kind === 'goals' && !('current' in result)) result.current = 0;
  if (kind === 'budgets') {
    check(!('month' in result) || result.month === month, 'Refresh to set a limit for the current month.');
    result.month = month;
  }
  for (const key of fields[kind]) {
    const value = result[key];
    if (editing && !Object.hasOwn(result, key)) continue;
    if (key === 'month' || (['monthly', 'deadline'].includes(key) && value == null)) continue;
    if (key === 'category' || key === 'name') {
      const max = key === 'category' ? 80 : 100;
      check(typeof value === 'string' && value.trim() && value.trim().length <= max && !value.includes('\0'),
        'Enter a ' + key + ' of up to ' + max + ' characters.');
      if (key === 'category') {
        check(!/^(income|savings?)$/i.test(value.trim()), 'Choose an expense category.');
        result[key] = cleanCategory(value, '', 'expense');
      } else result[key] = value.trim();
    } else if (key === 'deadline') {
      check(typeof value === 'string' && asDay(value) === value && value >= '1900-01-01' && value <= '2199-12-31',
        'Enter a valid target date.');
    } else if (key === 'annualRate') {
      check(Number.isFinite(value) && value >= 0 && value <= 100 && Math.round(value * 1000) / 1000 === value,
        'Enter an annual interest rate from 0 to 100 with up to three decimal places.');
    } else {
      const min = ['target', 'limit'].includes(key) ? 0.01 : 0;
      check(Number.isFinite(value) && value >= min && value <= 100000000 && Math.round(value * 100) / 100 === value,
        'Check the amounts. Limits and targets must be positive. Use up to two decimal places.');
    }
  }
  return result;
}

export function publicTarget({ id, category, limit, month, name, target, current, monthly, deadline, balance, annualRate, minimumPayment }) {
  if (category != null) return { id, category, limit: Number(limit), month: asDay(month) };
  if (balance != null) return { id, name, balance: Number(balance), annualRate: Number(annualRate), minimumPayment: Number(minimumPayment) };
  return { id, name, current: Number(current), target: Number(target), monthly: monthly == null ? null : Number(monthly), deadline: asDay(deadline) };
}
