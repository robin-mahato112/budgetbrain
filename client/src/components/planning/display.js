import { formatCurrency } from '../../utils/formatCurrency';

export function cash(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return formatCurrency(value, { decimals: Number.isInteger(Number(value)) ? 0 : 2 });
}

// Calendar dates are already in the account's local day. UTC formatting prevents a second offset.
export function dateLabel(value, options = { day: 'numeric', month: 'short' }) {
  if (!value) return 'Not set';
  const date = new Date(value.slice(0, 10) + 'T00:00:00Z');
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString('en-AU', { ...options, timeZone: 'UTC' });
}

export function nextWeekday(today, weekday) {
  const index = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(weekday);
  if (!today || index === -1) return '';
  const day = new Date(today + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + ((index - day.getUTCDay() + 7) % 7 || 7));
  return day.toISOString().slice(0, 10);
}

export function syncLabel(instant, timeZone) {
  if (!instant || Number.isNaN(Date.parse(instant))) return 'Not synced';
  return new Date(instant).toLocaleString('en-AU', {
    timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

export function offsetDay(today, days) {
  if (!today) return undefined;
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const moneyProps = { type: 'number', step: '0.01', min: '0.01', max: '100000000', required: true };
export const cadences = ['weekly', 'fortnightly', 'monthly'];
