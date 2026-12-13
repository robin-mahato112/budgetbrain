import { asDay, daysBetween, localDate } from '../../../server/services/calendar.js';
import { cleanCategory } from '../../../server/services/csv.js';
import { documentPreview, parseQuickAddText } from '../../../server/services/documentParsing.js';
import { AppError } from '../../../server/lib/errors.js';

const base = '/api/finance/documents';
const dayMs = 24 * 60 * 60 * 1000;
const invalid = 'Check each name, category, date and positive amount (up to two decimal places).';
const formats = { txt: 'text/plain', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pdf: 'application/pdf' };

function check(valid, message = invalid) {
  if (!valid) throw new Error(message);
}

async function readText(file) {
  check(file.size <= 128 * 1024, 'Choose a text file up to 128 KB.');
  const bytes = file.arrayBuffer ? await file.arrayBuffer() : await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.readAsArrayBuffer(file);
  });
  const message = 'Choose a readable UTF-8 text file.';
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error(message); }
  check(text.trim() && !text.includes('\0'), message);
  return text;
}

async function previewFile(file, kind) {
  check(file instanceof File && file.size, 'Choose a non-empty file.');
  const ext = file.name.split('.').at(-1).toLowerCase();
  const mimeType = file.type || (Object.hasOwn(formats, ext) && formats[ext]);
  check(Object.values(formats).includes(mimeType), 'Choose a PNG, JPEG, PDF or text file. Import CSV from Transactions.');
  const fileName = file.name;
  if (mimeType === 'text/plain') {
    return documentPreview({ fileName, mimeType, kind, text: await readText(file), status: 'TEXT_EXTRACTED' });
  }
  // This build has no PDF parser or OCR. No image or PDF bytes are read or stored.
  check(kind, 'Choose a document type for manual entry.');
  return {
    ...documentPreview({ fileName, mimeType, kind, text: '', status: 'MANUAL_FALLBACK' }),
    extractionMessage: 'Enter details from your original document. This browser version reads text files only.',
  };
}

function name(value, max = 120, min = 2) {
  check(typeof value === 'string' && value.trim().length >= min && value.trim().length <= max);
  return value.trim();
}

function amount(value) {
  check(['number', 'string'].includes(typeof value) && /^\d{1,9}(\.\d{1,2})?$/.test(value)
    && Number(value) > 0 && Number(value) <= 100000000);
  return Number(value);
}

function date(value) {
  check(typeof value === 'string' && asDay(value) === value && value >= '1900-01-01' && value < '2200-01-01');
  return value;
}

function confirmedEntries(state, kind, edited, today, now) {
  check(edited && typeof edited === 'object');
  // A posting in the same millisecond as the opening balance must still count.
  const timestamp = now.toISOString() === state.plan?.balanceAt ? new Date(now.getTime() + 1).toISOString() : now.toISOString();
  function posted(title, price, type, category, day) {
    const merchant = name(title);
    check(['expense', 'income'].includes(type));
    check(date(day) <= today, 'Record completed transactions here. Add future payments to your plan.');
    return {
      id: crypto.randomUUID(), merchant, description: merchant, type: type.toUpperCase(), source: 'document',
      amount: amount(price), category: cleanCategory(name(category, 80, 1), merchant, type),
      occurredAt: day === today ? timestamp : new Date(day).toISOString(), createdAt: timestamp,
    };
  }

  if (kind === 'quick_add') {
    const { items } = edited;
    check(Array.isArray(items) && items.length > 0 && items.length <= 15);
    return { rows: items.map(item => posted(item?.description, item?.amount, item?.type, item?.category, item?.occurredAt)) };
  }
  if (kind === 'payslip') return { rows: [posted(edited.employer, edited.netPay, 'income', 'Income', edited.payDate)] };
  if (kind === 'bill' || kind === 'invoice') {
    const provider = name(edited.provider, 100);
    const { frequency = 'one-time', paymentStatus, dueDate, category, amountDue } = edited;
    check(['due', 'paid'].includes(paymentStatus) && ['one-time', 'weekly', 'fortnightly', 'monthly'].includes(frequency));
    if (paymentStatus === 'paid') return { rows: [posted(provider, amountDue, 'expense', category, dueDate)] };
    check(Math.abs(daysBetween(today, date(dueDate))) <= 366, 'Choose a due date within one year.');
    check(!state.transactions.some(row => row.source === 'demo_balance'), 'Disconnect the demo before scheduling a personal bill.');
    return { schedule: {
      id: crypto.randomUUID(), type: 'expense', name: provider, amount: amount(amountDue), date: dueDate,
      anchorDay: Number(dueDate.slice(-2)), frequency, category: cleanCategory(name(category, 80, 1), provider, 'expense'),
      confirmed: true, essential: true,
    } };
  }
  check(kind === 'receipt' || kind === 'screenshot');
  return { rows: [posted(edited.merchant, edited.amount, edited.type, edited.category, edited.occurredAt)] };
}

export async function documents(state, method, path, data, params, now = new Date()) {
  const today = localDate(now, state.preferences?.timezone || 'Australia/Sydney');
  state.documents = state.documents.filter(item => Date.parse(item.expiresAt) > now.getTime());
  if (method === 'GET' && path === base) return structuredClone(state.documents.slice(0, 50));
  if (method === 'POST' && (path === base + '/quick-add' || path === base + '/upload')) {
    const fields = path === base + '/upload' ? await previewFile(data, params?.kind) : parseQuickAddText(data?.text, today);
    const preview = {
      id: crypto.randomUUID(), ...fields, status: 'NEEDS_CONFIRMATION',
      createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + dayMs).toISOString(),
    };
    state.documents.unshift(preview);
    return structuredClone(preview);
  }

  const match = /^\/api\/finance\/documents\/([^/]+)(\/confirm)?$/.exec(path);
  check(match && method === (match[2] ? 'POST' : 'DELETE'), 'Unsupported document action.');
  const index = state.documents.findIndex(item => item.id === match[1]);
  if (index < 0) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'This preview expired or has already been processed.');
  if (method === 'DELETE') {
    state.documents.splice(index, 1);
    return;
  }

  // Validate the entire batch before consuming the preview or posting a single row.
  const preview = state.documents[index];
  const { rows, schedule } = confirmedEntries(state, preview.kind, data?.editedData ?? preview.extractedData, today, now);
  if (schedule) state.schedules.push(schedule);
  else state.transactions.unshift(...rows);
  state.documents.splice(index, 1);
  if (schedule) return { saved: 1, schedule };
  return rows.length === 1 ? { saved: 1, transactions: rows } : { saved: rows.length };
}
