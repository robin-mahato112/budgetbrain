// Recurrence uses calendar dates, never elapsed local hours (DST days are not always 24 hours).
const DAY = 86400000;
const formatters = new Map();

export function localDate(instant = new Date(), timezone = 'UTC') {
  if (!formatters.has(timezone)) {
    formatters.set(timezone, new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    }));
  }
  // Avoid depending on locale-specific separators or field order in ICU.
  const parts = formatters.get(timezone).formatToParts(instant);
  const field = (key) => parts.find((part) => part.type === key).value;
  return [field('year'), field('month'), field('day')].join('-');
}

// Prisma @db.Date fields are calendar dates encoded at UTC midnight, not local instants.
export function asDay(value) {
  if (!value || (value instanceof Date && Number.isNaN(value.getTime()))) return null;
  const day = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const stamp = Date.parse(day);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().startsWith(day) ? day : null;
}

export const addDays = (day, offset) => new Date(Date.parse(day) + offset * DAY).toISOString().slice(0, 10);
export const daysBetween = (start, end) => (Date.parse(end) - Date.parse(start)) / DAY;

// Clamp to the shorter month without letting February move a 31st payment to the 28th forever.
export function occurrence(day, frequency, index = 1, anchor = Number(day.slice(-2))) {
  if (index === 0) return day;
  if (frequency === 'weekly' || frequency === 'fortnightly') return addDays(day, index * (frequency === 'weekly' ? 7 : 14));
  if (frequency !== 'monthly') return null;
  const [year, month] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + index, 0));
  last.setUTCDate(Math.min(anchor, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

// The first instant of a local calendar day can differ from midnight during a timezone
// transition. A binary search covers both local DST boundaries and non-hour UTC offsets.
export function startOfDay(day, timezone = 'UTC') {
  const midnight = Date.parse(day);
  if (timezone === 'UTC') return new Date(midnight);
  let low = midnight - DAY;
  let high = midnight + DAY;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (localDate(mid, timezone) < day) low = mid + 1;
    else high = mid;
  }
  return new Date(low);
}

export function monthBounds(value = new Date(), timezone = 'UTC') {
  const day = localDate(value, timezone).slice(0, 7) + '-01';
  return {
    start: startOfDay(day, timezone),
    end: startOfDay(occurrence(day, 'monthly'), timezone),
  };
}
