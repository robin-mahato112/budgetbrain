import { AppError } from '../lib/errors.js';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { sydneyDay } from './scheduleService.js';
import { categorizeTransaction } from './transactionImportService.js';

const maxBytes = env.MAX_UPLOAD_SIZE_MB * 1024 * 1024;
const allowedTypes = new Set(['image/png', 'image/jpeg', 'application/pdf', 'text/plain']);
const pendingDocuments = new Map();
const previewLifetimeMs = 30 * 60 * 1000;

function sweepPreviews() {
  const cutoff = Date.now() - previewLifetimeMs;
  for (const [id, document] of pendingDocuments) {
    if (!document.confirming && Date.parse(document.createdAt) <= cutoff) pendingDocuments.delete(id);
  }
}

function storePreview(document) {
  sweepPreviews();
  const owned = [...pendingDocuments.values()].filter(item => item.userId === document.userId);
  if (owned.length >= 32) {
    const oldest = owned.find(item => !item.confirming);
    if (!oldest) throw new AppError(429, 'PREVIEW_LIMIT', 'Finish saving your current entries first.');
    pendingDocuments.delete(oldest.id);
  }
  pendingDocuments.set(document.id, document);
  return publicDocument(document);
}

export function uploadAndExtract({ userId, fileName, mimeType, size, kind, contentText = '' }) {
  if (!env.UPLOADS_ENABLED) {
    throw new AppError(503, 'UPLOADS_DISABLED', 'Uploads are currently disabled.');
  }
  if (!allowedTypes.has(mimeType)) {
    throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Upload a PNG, JPEG, PDF, or plain text file. Use Transactions for CSV statements.');
  }
  if (!size) throw new AppError(400, 'EMPTY_DOCUMENT', 'Choose a file with content.');
  if (size > maxBytes) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Uploads must be 5MB or smaller');
  }

  const documentKind = normalizeKind(kind || inferKind(fileName, contentText));
  const extractedData = extractData(documentKind, contentText);
  const document = {
    id: randomUUID(),
    userId,
    fileName: String(fileName || 'uploaded-document').slice(0, 160),
    mimeType,
    size,
    kind: documentKind,
    status: 'NEEDS_CONFIRMATION',
    extractionStatus: contentText ? 'TEXT_PREVIEW' : 'MANUAL_FALLBACK',
    extractionMessage: contentText ? 'Check the fields read from your text file.' : 'Enter the values from your document to create a ledger entry.',
    extractedData: { ...extractedData, aiDetected: false },
    createdAt: new Date().toISOString(),
  };
  return storePreview(document);
}

export function parseQuickAddText(userId, text) {
  const source = String(text || '').trim();
  if (!source) throw new AppError(400, 'EMPTY_QUICK_ADD', 'Enter a sentence to scan');
  const parts = source.split(/(?:\s+and\s+|,\s+)(?=(?:I\s+)?(?:got paid|received|earned|spent|paid|bought|\$|\d))/i);
  if (parts.length > 40) throw new AppError(400, 'TOO_MANY_ITEMS', 'Review up to 40 entries at a time.');
  const items = parts.map(part => {
    const today = sydneyDay();
    if (/\byesterday\b/i.test(part)) today.setUTCDate(today.getUTCDate() - 1);
    if (/\btomorrow\b/i.test(part)) today.setUTCDate(today.getUTCDate() + 1);
    const explicitDate = part.match(/\b\d{4}-\d{2}-\d{2}\b/);
    const clause = part.replace(/\b(?:today|yesterday|tomorrow|\d{4}-\d{2}-\d{2})\b/gi, '').trim();
    const income = /\b(got paid|received|earned|was paid)\b/i.test(clause);
    const match = clause.match(/(?:\$\s*|\b)(\d[\d,]*(?:\.\d+)?)/);
    const magnitude = match?.[1] || '';
    const tail = match && clause.slice(match.index + match[0].length).trim().replace(/^(?:from|on|at|for|to)\s+/i, '').replace(/[.!]+$/, '').trim();
    const description = titleCase((tail || clause).slice(0, 120));
    return {
      merchant: description, description,
      amount: readAmount(magnitude) || 0,
      category: income ? 'Income' : categorizeTransaction(description, 'expense'),
      type: income ? 'income' : 'expense',
      occurredAt: explicitDate?.[0] || today.toISOString().slice(0, 10),
      aiDetected: false,
    };
  });
  return storeQuickAdd(userId, source, items);
}

export function storeQuickAdd(userId, source, items, extractionStatus = 'TEXT_PREVIEW') {
  const document = {
    id: randomUUID(),
    userId,
    fileName: 'quick-add.txt',
    mimeType: 'text/plain',
    size: source.length,
    kind: 'quick_add',
    extractionStatus,
    status: 'NEEDS_CONFIRMATION',
    extractedData: { items },
    createdAt: new Date().toISOString(),
  };
  return storePreview(document);
}

export function getPendingDocument(userId, id) {
  sweepPreviews();
  const document = pendingDocuments.get(id);
  if (!document || document.userId !== userId) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Uploaded document not found');
  if (document.confirming) throw new AppError(409, 'CONFIRM_IN_PROGRESS', 'This entry is being saved.');
  return document;
}

export async function confirmPendingDocument(userId, id, save) {
  const document = getPendingDocument(userId, id);
  document.confirming = true;
  try {
    const result = await save(document);
    pendingDocuments.delete(id);
    return result;
  } finally {
    delete document.confirming;
  }
}

export function deletePendingDocument(userId, id) {
  getPendingDocument(userId, id);
  pendingDocuments.delete(id);
}

export function listPendingDocuments(userId) {
  sweepPreviews();
  return [...pendingDocuments.values()].filter((document) => document.userId === userId).map(publicDocument);
}

export function publicDocument(document) {
  const { userId, confirming, ...safe } = document;
  return safe;
}

function normalizeKind(kind) {
  return ['receipt', 'payslip', 'bill', 'screenshot', 'invoice', 'quick_add'].includes(kind) ? kind : 'receipt';
}

function inferKind(fileName, text) {
  const value = `${fileName || ''} ${text || ''}`.toLowerCase();
  if (/pay\s*slip|payslip|gross|net pay|tax withheld/.test(value)) return 'payslip';
  if (/bill|due|invoice|provider/.test(value)) return 'bill';
  return 'receipt';
}

function extractData(kind, source) {
  if (kind === 'payslip') {
    const netPay = extractLabeledAmount(source, ['net pay', 'net', 'take.home pay']) || 0;
    const grossPay = extractLabeledAmount(source, ['gross pay', 'gross']) || 0;
    const taxWithheld = extractLabeledAmount(source, ['tax withheld', 'tax']) || 0;
    return {
      aiDetected: true,
      employer: extractName(source) || '',
      payDate: extractDate(source),
      payPeriod: '',
      grossPay,
      taxWithheld,
      netPay,
      hoursWorked: null,
      hourlyRate: null,
      superannuation: null,
      type: 'income',
      category: 'Income',
      description: 'Payslip income',
    };
  }
  if (kind === 'bill' || kind === 'invoice') {
    return {
      aiDetected: true,
      provider: extractName(source) || '',
      dueDate: extractDate(source),
      amountDue: extractAmount(source) || 0,
      category: categorizeTransaction(source, 'expense'),
      recurring: /monthly|weekly|recurring/i.test(source),
      paymentStatus: /\bpaid\b/i.test(source) && !/\b(unpaid|not\s+paid|not\s+yet\s+paid|to\s+be\s+paid)\b/i.test(source) ? 'paid' : 'due',
      type: 'expense',
      description: 'Bill payment',
    };
  }
  return {
    aiDetected: true,
    merchant: extractName(source) || '',
    occurredAt: extractDate(source),
    amount: extractAmount(source) || 0,
    category: categorizeTransaction(source, 'expense'),
    description: 'Receipt expense',
    paymentType: /visa|mastercard|card/i.test(source) ? 'Card' : '',
    type: 'expense',
  };
}

function extractAmount(text) {
  const match = String(text).match(/\btotal\s*:?\s*\$?\s*(\d[\d,]*(?:\.\d+)?)/i) || String(text).match(/\$\s*(\d[\d,]*(?:\.\d+)?)/);
  return readAmount(match?.[1]);
}

function readAmount(value) {
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value || '') ? Number(value.replaceAll(',', '')) : null;
}

function extractLabeledAmount(text, labels) {
  for (const label of labels) {
    const match = String(text).match(new RegExp(`${label}\\s*:?\\s*\\$?\\s*(\\d[\\d,]*(?:\\.\\d+)?)`, 'i'));
    if (match) return readAmount(match[1]);
  }
  return null;
}

function extractDate(text) {
  const iso = String(text).match(/\d{4}-\d{2}-\d{2}/);
  if (iso) return iso[0];
  return sydneyDay().toISOString().slice(0, 10);
}

function extractName(text) {
  const words = String(text).split(/\r?\n|,|\s{2,}/).map((item) => item.trim()).filter(Boolean);
  const useful = words.find((line) => /[a-z]/i.test(line) && !/\d{4}-\d{2}-\d{2}|\$?\d/.test(line));
  return useful ? titleCase(useful.slice(0, 80)) : '';
}

function titleCase(value) {
  return String(value).replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}
