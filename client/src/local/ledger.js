import { asDay, localDate } from '../../../server/services/calendar.js';
import { cleanCategory, csvKeyFactory, isUnclearDescription, parseTransactionCsv } from '../../../server/services/csv.js';
import { transactionDay } from '../../../server/services/forecast.js';
import { preferencesFor } from '../../../server/services/preferences.js';

const base = '/api/finance/transactions';
const synced = row => ['demo_bank', 'linked_bank'].includes(row.source);
const fields = ['merchant', 'description', 'category', 'type', 'amount', 'occurredAt'];
const invalid = () => new Error('Check the transaction fields before saving.');
const missing = () => new Error('Transaction not found');

// Storage uses unsigned amounts and upper-case types. The HTTP ledger returns signed amounts.
function view(row, timezone) {
  const { id, merchant, description, source, occurredAt } = row;
  const type = row.type.toLowerCase();
  return {
    id, merchant, description: description ?? null, source, occurredAt, type,
    category: cleanCategory(row.category, description || merchant, type),
    amount: (type === 'income' ? 1 : -1) * Number(row.amount),
    day: transactionDay(row, timezone),
  };
}

function list(rows, params, timezone) {
  const limit = Number(params.limit ?? 50);
  const offset = Number(params.offset ?? 0);
  const search = typeof params.search === 'string' ? params.search.trim() : params.search ?? '';
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0
    || offset > 10000000 || typeof search !== 'string' || search.length > 120 || search.includes('\0')) {
    throw new Error('Invalid transaction search or page');
  }
  const query = search.toLowerCase();
  const snapshot = rows.filter(row => row.source === 'demo_balance').map(row => row.createdAt).sort().at(-1);
  return rows
    .filter(row => row.source !== 'demo_balance' && (!snapshot || row.source === 'demo_bank' || row.createdAt > snapshot))
    .filter(row => !query || [row.merchant, row.category, row.description].some(text => text?.toLowerCase().includes(query)))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(offset, offset + limit)
    .map(row => view(row, timezone));
}

function changes(data, old, now, timezone) {
  if (!data || typeof data !== 'object' || !Object.keys(data).length || Object.keys(data).some(key => !fields.includes(key))) {
    throw invalid();
  }
  const input = { ...old, ...data };
  if (typeof input.category !== 'string' || !input.category.trim() || input.category.trim().length > 80) throw invalid();
  if (old && synced(old)) {
    if (!data.category || Object.keys(data).length !== 1) throw new Error('Only the category can be changed on a synced transaction.');
    return { category: cleanCategory(data.category, old.merchant, old.type) };
  }
  const type = data.type === undefined ? old?.type.toLowerCase() : data.type;
  if (!['expense', 'income', 'saving'].includes(type)) throw invalid();
  if (typeof input.merchant !== 'string' || input.merchant.trim().length > 120
    || (input.description != null && (typeof input.description !== 'string' || input.description.trim().length > 500))) {
    throw invalid();
  }
  if (isUnclearDescription(input.merchant)) throw new Error('Please enter a clearer description, like Lunch, Rent, or Salary.');
  const amount = Number(input.amount);
  if (!['number', 'string'].includes(typeof input.amount) || !Number.isFinite(amount) || amount < 0.01
    || amount > 100000000 || amount !== Number(amount.toFixed(2))) {
    throw new Error('Enter an amount of at least 0.01 with up to two decimal places, up to 100,000,000.');
  }
  const timestamp = now.toISOString();
  let occurredAt = old?.occurredAt ?? timestamp;
  if (data.occurredAt !== undefined) {
    const value = data.occurredAt;
    if (typeof value !== 'string' || !asDay(value)
      || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)
      || !Number.isFinite(Date.parse(value))) throw invalid();
    occurredAt = new Date(value).toISOString();
  }
  const today = localDate(now, timezone);
  const day = transactionDay({ occurredAt }, timezone);
  if (day > today) throw new Error('Use the planner for future income or expenses.');
  if (data.occurredAt && day === today && occurredAt.endsWith('T00:00:00.000Z')) occurredAt = timestamp;
  const merchant = input.merchant.trim();
  const description = input.description?.trim() || null;
  const category = old && type.toUpperCase() !== old.type && !data.category ? '' : input.category;
  return { merchant, description, amount, type: type.toUpperCase(), occurredAt,
    category: cleanCategory(category, description || merchant, type) };
}

function importCsv(rows, text, now, timezone) {
  if (typeof text === 'string' && new TextEncoder().encode(text).length > 256 * 1024) throw new Error('Choose a CSV up to 256 KB.');
  const parsed = parseTransactionCsv(text);
  const today = localDate(now, timezone);
  const future = parsed.findIndex(row => row.occurredAt.toISOString().slice(0, 10) > today);
  if (future !== -1) throw new Error(`Row ${future + 2} is in the future. Add upcoming payments to the planner.`);
  const legacyKey = csvKeyFactory();
  const known = new Set(rows.filter(row => row.source === 'csv').map(row =>
    row.importKey ?? legacyKey({ ...row, occurredAt: new Date(row.occurredAt) })));
  const added = [];
  const categories = {};
  for (const { userId, occurredAt, ...row } of parsed) {
    if (known.has(row.importKey)) continue;
    known.add(row.importKey);
    categories[row.category] = (categories[row.category] || 0) + 1;
    added.push({ ...row, id: crypto.randomUUID(), occurredAt: occurredAt.toISOString(), createdAt: now.toISOString() });
  }
  // Commit only after the whole statement passes validation.
  rows.push(...added);
  return { imported: added.length, skipped: parsed.length - added.length, categories };
}

export function ledger(state, method, path, data, params = {}, now = new Date()) {
  const { transactions: rows } = state;
  const { timezone } = preferencesFor(state);
  if (method === 'GET' && path === base) return list(rows, params, timezone);
  if (method === 'POST' && path === base + '/import') return importCsv(rows, data, now, timezone);
  if (method === 'POST' && path === base) {
    const row = { ...changes(data, null, now, timezone), id: crypto.randomUUID(), source: 'manual', createdAt: now.toISOString() };
    rows.push(row);
    return view(row, timezone);
  }
  const id = path.startsWith(base + '/') && path.slice(base.length + 1);
  const index = rows.findIndex(row => row.id === id && row.source !== 'demo_balance');
  const old = rows[index];
  if (!old) throw missing();
  if (method === 'DELETE' && !synced(old)) {
    rows.splice(index, 1);
    return;
  }
  if (method !== 'PATCH') throw missing();
  rows[index] = { ...old, ...changes(data, old, now, timezone) };
  return view(rows[index], timezone);
}
