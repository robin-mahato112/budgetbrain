import { AppError } from '../lib/errors.js';
import { addDays, asDay } from './calendar.js';
import { readDocument } from './localOcrService.js';
import { categorizeTransaction } from './transactionImportService.js';

const kinds = ['receipt', 'payslip', 'bill', 'invoice', 'screenshot'];
const amountToken = /(?:\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.\d{1,2})?(?![\d/-]|[.,]\d)/;
const currency = new RegExp('(?:\\$|\\b(?:AUD|USD|NZD)\\s+)\\s*(' + amountToken.source + ')', 'i');
const amount = (value) => Number(value.replaceAll(',', ''));
const normalise = (value) => value.replace(/\s+/g, ' ').trim().slice(0, 120);

function labeledAmount(text, labels) {
  // An explicit amount label wins over dates, receipt IDs, subtotals and tax amounts.
  const pattern = new RegExp('\\b(?:' + labels + ')\\b[ \\t:=-]*(?:(?:AUD|USD|NZD)\\s*)?\\$?\\s*(' + amountToken.source + ')', 'ig');
  const values = [...text.matchAll(pattern)];
  return values.length ? amount(values.at(-1)[1]) : null;
}

function total(text) {
  const labeled = labeledAmount(text, 'grand total|total due|amount due|balance due|total payable|amount paid|total paid')
    ?? labeledAmount(text, '(?<!sub )total');
  if (labeled !== null) return labeled;
  const values = [...text.matchAll(new RegExp(currency, 'gi'))];
  return values.length === 1 ? amount(values[0][1]) : null;
}

function dateInText(text, preferred, requireLabel = false) {
  const datePattern = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})\b/;
  const keyLine = text.split(/\r?\n/).find((line) => preferred.test(line) && datePattern.test(line));
  if (!keyLine && requireLabel) return '';
  const value = (keyLine || text).match(datePattern)?.[1];
  if (!value) return '';
  if (value.includes('-')) return asDay(value) || '';
  const [day, month, year] = value.split(/[/.]/);
  return asDay([year, month.padStart(2, '0'), day.padStart(2, '0')].join('-')) || '';
}

function nameInText(text) {
  const lines = text.split(/\r?\n/).map(normalise);
  const tagged = lines.find((line) => /^(employer|provider|merchant|supplier)\s*:/i.test(line));
  if (tagged) return tagged.split(':').slice(1).join(':').trim();
  return lines.find((line) => /\p{L}/u.test(line)
    && !/[$@]|\d{5,}|\b(invoice|payslip|receipt|date|gross|net|total|payment|bill|tax|amount|due|period|account|abn)\b/i.test(line)) || '';
}

export function extractFields(kind, text) {
  const name = nameInText(text);
  if (kind === 'payslip') {
    return {
      employer: name, payDate: dateInText(text, /pay(?:ment)? date|date paid/i),
      netPay: labeledAmount(text, 'net pay|net amount|take.home pay|net salary|net'),
      grossPay: labeledAmount(text, 'gross pay|gross'), taxWithheld: labeledAmount(text, 'tax withheld|payg|tax'),
      type: 'income', category: 'Income',
    };
  }
  const category = categorizeTransaction(name, 'expense');
  if (kind === 'bill' || kind === 'invoice') {
    const isPaid = /\b(paid in full|payment received|status:\s*paid)\b/i.test(text);
    return {
      provider: name, amountDue: total(text),
      dueDate: dateInText(text, isPaid ? /\bpaid\b|payment date/i : /\bdue\b/i, true),
      frequency: text.match(/\b(fortnightly|weekly|monthly)\b/i)?.[0].toLowerCase() || 'one-time',
      paymentStatus: isPaid ? 'paid' : 'due',
      type: 'expense', category: ['Other', 'Uncategorised'].includes(category) ? 'Bills' : category,
    };
  }
  return {
    merchant: name, occurredAt: dateInText(text, /date/i), amount: total(text),
    type: 'expense', category,
  };
}

export async function uploadAndExtract({ fileName, mimeType, kind, data }) {
  const { text, status } = await readDocument(data, mimeType);
  const documentKind = kind || (/net pay|payslip/i.test(text) ? 'payslip' : /bill|invoice|amount due/i.test(text) ? 'bill' : 'receipt');
  if (!kinds.includes(documentKind)) throw new AppError(400, 'INVALID_KIND', 'Choose a supported document type.');
  const messages = {
    MANUAL_FALLBACK: 'No readable text was found. Enter the details manually.',
    TEXT_EXTRACTED: 'Review the suggested details, especially the amount and date.',
    OCR_EXTRACTED: 'Local OCR can misread a scan. Check each field before confirming.',
  };
  return {
    kind: documentKind, mimeType, fileName: String(fileName || 'Document').slice(0, 160),
    extractionStatus: status, extractionMessage: messages[status],
    extractedData: extractFields(documentKind, text),
  };
}

export function parseQuickAddText(text, today) {
  if (typeof text !== 'string' || !text.trim() || text.length > 1000) {
    throw new AppError(400, 'EMPTY_QUICK_ADD', 'Enter a sentence of up to 1,000 characters.');
  }
  const parts = text.trim()
    .split(/\s+and\s+(?=(?:I\s+)?(?:[$\d]|got paid|earned|spent|paid|received))|,\s+|,(?=\$)|\.\s+(?=I\s)|[;\n]+/i)
    .map((part) => part.trim()).filter(Boolean);
  if (!parts.length) throw new AppError(400, 'EMPTY_QUICK_ADD', 'Enter a transaction sentence.');
  if (parts.length > 15) throw new AppError(400, 'TOO_MANY_ITEMS', 'Preview up to 15 items at once.');
  const items = parts.map((part) => {
    const prices = [...part.matchAll(new RegExp(currency, 'gi'))];
    if (prices.length > 1) throw new AppError(400, 'QUICK_ADD_SPLIT', 'Put one payment per line so that each amount can be matched.');
    const price = prices[0] || part.match(new RegExp('(?:^|\\s)(' + amountToken.source + ')(?=\\s|$)'));
    if (!price || !amount(price[1])) {
      throw new AppError(400, 'QUICK_ADD_AMOUNT', 'Include an amount for each item. For example, “I spent $25 on lunch”.');
    }
    const income = /\b(?:got paid|was paid|earned|received|deposited)\b/i.test(part)
      || (!/\b(?:spent|paid|bought)\b/i.test(part) && /\b(?:salary|wages?|income)\b/i.test(part));
    const type = income ? 'income' : 'expense';
    const name = normalise(part.replace(price[0], ' ')
      .replace(/^(?:i\s+)?(?:got paid|was paid|earned|received|spent|paid|deposited|bought)\b\s*/i, '')
      .replace(/\b(?:today|yesterday)\b/ig, '').trim()
      .replace(/^(?:from|at|on|for|to)\s+/i, '').replace(/[.!]+$/, ''));
    const description = name ? name.charAt(0).toUpperCase() + name.slice(1) : income ? 'Pay' : '';
    return {
      type, description, amount: amount(price[1]),
      category: type === 'income' ? 'Income' : categorizeTransaction(name, 'expense'),
      occurredAt: /\byesterday\b/i.test(part) ? addDays(today, -1) : today,
    };
  });
  return {
    fileName: 'Quick add', mimeType: 'text/plain', kind: 'quick_add', extractedData: { items },
    extractionStatus: 'QUICK_ADD', extractionMessage: 'Check income, expenses and dates before saving.',
  };
}
