const DAY = 86400000;
export const MAX_FORECAST_DAYS = 366;
export const CALCULATION_TIMEZONE = 'Australia/Sydney';

// Stored date-only values are UTC calendar tokens, NOT instants to shift by timezone.
// Only the current instant is converted to Sydney's local calendar date.
export function sydneyDay(value = new Date()) {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: CALCULATION_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant);
  const part = (type) => Number(parts.find((item) => item.type === type).value);
  return new Date(Date.UTC(part('year'), part('month') - 1, part('day')));
}

export function day(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function nextOccurrence(value, frequency) {
  const anchor = day(value);
  const tomorrow = new Date(anchor.getTime() + DAY);
  return occurrenceDates(anchor, frequency, tomorrow, new Date(tomorrow.getTime() + 32 * DAY))[0];
}

// Jump directly to the window instead of replaying years of old occurrences.
// Calendar recurrences retain the original day (Jan 31 -> Feb 28 -> Mar 31).
export function occurrenceDates(value, frequency, from, until) {
  const anchor = day(value); const start = day(from); const end = day(until);
  if (!anchor || !start || !end || end < start || end - start > MAX_FORECAST_DAYS * DAY) return [];
  if (frequency === 'ONE_TIME') return anchor >= start && anchor <= end ? [anchor] : [];
  const interval = { WEEKLY: 7, FORTNIGHTLY: 14 }[frequency];
  const months = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 }[frequency];
  if (!interval && !months) return [];
  let index = interval
    ? Math.max(0, Math.ceil((start - anchor) / (interval * DAY)))
    : Math.max(0, Math.floor(((start.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + start.getUTCMonth() - anchor.getUTCMonth()) / months));
  const dates = [];
  for (; dates.length <= 54; index += 1) {
    let due;
    if (interval) due = new Date(anchor.getTime() + index * interval * DAY);
    else {
      due = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + index * months, 1));
      const lastDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate();
      due.setUTCDate(Math.min(anchor.getUTCDate(), lastDay));
    }
    if (due > end) break;
    if (due >= start) dates.push(due);
  }
  return dates;
}
