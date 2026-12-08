import { AppError } from '../lib/errors.js';
import { fromCents, toCents } from '../lib/money.js';

// Statement amounts can include accounting parentheses or a currency symbol.
export function parseCsvMoney(value) {
  let text = String(value ?? '').trim();
  if (!text) return 0;
  const parentheses = text.startsWith('(') && text.endsWith(')');
  if (parentheses) text = text.slice(1, -1).trim();
  const match = /^([+-]?)\s*[$£€¥]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?$/.exec(text);
  if (!match || (parentheses && match[1])) throw new AppError(400, 'CSV_INVALID_AMOUNT', 'Use a plain amount with up to two decimal places and correctly grouped thousands.');
  const units = match[2].replaceAll(',', '');
  if (units.replace(/^0+/, '').length > 10) throw new AppError(400, 'CSV_INVALID_AMOUNT', 'Amount exceeds the supported range.');
  const cents = toCents(units + (match[3] || ''));
  return fromCents(parentheses || match[1] === '-' ? -cents : cents);
}

export function parseCsvDate(value) {
  const text = String(value ?? '').trim();
  const au = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(text);
  const iso = au ? [au[4], au[3].padStart(2, '0'), au[1].padStart(2, '0')].join('-') : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith('0000')) return null;
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? date : null;
}
