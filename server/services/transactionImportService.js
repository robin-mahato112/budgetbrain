import { createHash } from 'node:crypto';
import { AppError } from '../lib/errors.js';

const REQUIRED_COLUMNS = ['date', 'description', 'amount', 'type'];
const MAX_ROWS = 500;

// Match whole words. "Pay" in "repayment" and "rent" in "current" are not transactions.
const categoryRules = [
  ['Housing', /\b(rent|room|housing|mortgage)\b/i],
  ['Groceries', /\b(woolworths|coles|aldi|grocery|groceries)\b/i],
  ['Subscriptions', /\b(netflix|spotify|disney|subscription[s]?)\b/i],
  ['Transport', /\b(uber|opal|fuel|petrol|transport)\b/i],
  ['Bills', /\b(phone|internet|telstra|optus|electricity|bills?)\b/i],
  ['Dining', /\b(restaurant|cafe|café|mcdonalds|kfc|lunch|dinner|dining)\b/i],
  ['Insurance', /\binsurance\b/i],
  ['Debt', /\b(loan|emis?|repayment[s]?|credit card|debt)\b/i],
];

export function categorizeTransaction(description, type = '') {
  const kind = type.toLowerCase();
  if (kind === 'income') return 'Income';
  if (kind === 'saving') return 'Savings';
  const text = String(description || '').trim();
  if (!text || /\b(everything|unclear|unknown)\b/i.test(text)) return 'Uncategorised';
  if (/\b(salary|wages?|pay|payroll)\b/i.test(text)) return kind ? 'Mixed / Needs Review' : 'Income';
  const matched = categoryRules.filter(([, pattern]) => pattern.test(text));
  if (matched.length > 1) return 'Mixed / Needs Review';
  return matched[0]?.[0] || 'Other';
}

export function cleanCategory(category, description = '', type = '') {
  const kind = type.toLowerCase();
  if (kind === 'income') return 'Income';
  if (kind === 'saving') return 'Savings';
  const raw = String(category || '').trim();
  if (!raw) return categorizeTransaction(description, kind);
  if (/^(everything|unknown|uncategori[sz]ed)$/i.test(raw)) return 'Uncategorised';
  if (/mixed|needs review/i.test(raw) || (kind === 'expense' && /^(income|savings?)$/i.test(raw))) {
    return 'Mixed / Needs Review';
  }
  const name = categoryRules.find(([label]) => label.toLowerCase() === raw.toLowerCase());
  return name?.[0] || raw;
}

export function isUnclearDescription(value) {
  return String(value || '').trim().length < 2;
}

// Preserve repeated purchases in a statement while making repeated imports idempotent.
// Include the ordinal only when no bank-issued ID distinguishes equal transactions.
export function csvKeyFactory() {
  const occurrences = new Map();
  return (transaction, statementId = '') => {
    const { occurredAt, type, amount, description, merchant } = transaction;
    const identity = JSON.stringify([
      occurredAt.toISOString().slice(0, 10),
      type.toUpperCase(),
      Math.round(Number(amount) * 100),
      (description || merchant).trim().replace(/\s+/g, ' ').toLowerCase(),
    ]);
    const ordinal = occurrences.get(identity) || 0;
    occurrences.set(identity, ordinal + 1);
    const key = statementId ? ['csv-id', statementId] : ['csv', identity, ordinal];
    return createHash('sha256').update(JSON.stringify(key)).digest('hex');
  };
}

export function parseTransactionCsv(csvText, userId) {
  if (typeof csvText !== 'string' || !csvText.trim()) {
    throw new AppError(400, 'CSV_EMPTY', 'CSV file is empty');
  }

  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ''));
  if (rows.length < 2) throw new AppError(400, 'CSV_EMPTY', 'CSV must include a header row and at least one transaction');
  const headers = rows[0].map((header) => header.trim().toLowerCase());
  if (new Set(headers).size !== headers.length) {
    throw new AppError(400, 'CSV_DUPLICATE_COLUMNS', 'CSV column names must be unique');
  }
  const missing = REQUIRED_COLUMNS.filter((column) => !headers.includes(column));
  if (missing.length) throw new AppError(400, 'CSV_MISSING_COLUMNS', `CSV is missing required columns: ${missing.join(', ')}`);
  const indexes = Object.fromEntries(headers.map((header, index) => [header, index]));
  const dataRows = rows.slice(1);
  if (dataRows.length > MAX_ROWS) throw new AppError(400, 'CSV_TOO_LARGE', `Import up to ${MAX_ROWS} transactions at a time`);

  const importKey = csvKeyFactory();
  return dataRows.map((row, index) => {
    const rowNumber = index + 2;
    const cell = (name) => String(row[indexes[name]] ?? '').trim();
    const dateText = cell('date');
    const description = cell('description');
    const amountText = cell('amount');
    const amountValue = Number(amountText);
    const type = normalizeType(cell('type').toLowerCase(), amountValue);
    const occurredAt = new Date(`${dateText}T00:00:00Z`);

    if (row.length !== headers.length) throw new AppError(400, 'CSV_SHAPE', `Row ${rowNumber} has the wrong number of columns`);
    if (Number.isNaN(occurredAt.getTime()) || occurredAt.toISOString().slice(0, 10) !== dateText) {
      throw new AppError(400, 'CSV_INVALID_DATE', `Row ${rowNumber} needs a valid date in YYYY-MM-DD format`);
    }
    if (isUnclearDescription(description) || description.length > 500 || description.includes('\0')) {
      throw new AppError(400, 'CSV_INVALID_DESCRIPTION', `Row ${rowNumber} needs a description of 2 to 500 characters`);
    }
    if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(amountText) || amountValue === 0 || Math.abs(amountValue) > 100000000) {
      throw new AppError(400, 'CSV_INVALID_AMOUNT', `Row ${rowNumber} needs a nonzero amount with up to 2 decimal places`);
    }
    if (!type) throw new AppError(400, 'CSV_INVALID_TYPE', `Row ${rowNumber} must use income, expense, or saving`);
    if (type === 'income' && amountValue < 0) {
      throw new AppError(400, 'CSV_CONFLICTING_TYPE', `Row ${rowNumber} has a negative income. Check its amount and type`);
    }
    const transaction = {
      userId,
      merchant: description.slice(0, 120),
      description,
      amount: Math.abs(amountValue),
      type: type.toUpperCase(),
      category: categorizeTransaction(description, type),
      occurredAt,
      source: 'csv',
    };
    return { ...transaction, importKey: importKey(transaction, cell('transaction_id')) };
  });
}

function normalizeType(rawType, amount) {
  if (['income', 'expense', 'saving'].includes(rawType)) return rawType;
  if (rawType === 'credit') return 'income';
  if (rawType === 'debit') return 'expense';
  if (!rawType && Number.isFinite(amount)) return amount < 0 ? 'expense' : 'income';
  return null;
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;
  const invalid = () => new AppError(400, 'CSV_INVALID_QUOTES', `Check quotation marks in row ${rows.length + 1}`);
  for (let index = 0; index <= text.length; index += 1) {
    const char = text[index] ?? '\n';
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else {
        field += char;
      }
    } else if (char === ',' || char === '\r' || char === '\n') {
      row.push(field);
      field = '';
      closed = false;
      if (char !== ',') {
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) {
      quoted = true;
    } else if (char === '"' || (closed && char.trim())) {
      throw invalid();
    } else {
      field += char;
    }
  }
  if (quoted) throw invalid();
  return rows;
}
