import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { withBankLock } from '../services/bankLock.js';
import { localDate, daysBetween } from '../services/calendar.js';
import { parseQuickAddText, uploadAndExtract } from '../services/documentExtractionService.js';
import { cleanCategory } from '../services/transactionImportService.js';

const ttlMs = 24 * 60 * 60 * 1000;
const missing = () => new AppError(404, 'DOCUMENT_NOT_FOUND', 'This preview expired or has already been processed.');
const activePreview = (req) => ({ id: req.params.id, userId: req.user.id, expiresAt: { gt: new Date() } });
const todayFor = (user) => localDate(new Date(), user.preferences?.timezone);
const publicPreview = ({ userId, ...preview }) => ({ ...preview, status: 'NEEDS_CONFIRMATION' });

export const purgeExpiredPreviews = () => prisma.documentPreview.deleteMany({ where: { expiresAt: { lte: new Date() } } });

async function createPreview(userId, fields, res) {
  const record = await prisma.documentPreview.create({
    data: { ...fields, userId, expiresAt: new Date(Date.now() + ttlMs) },
  });
  res.status(201).json(publicPreview(record));
}

export async function uploadDocument(req, res) {
  const fields = await uploadAndExtract({
    mimeType: req.headers['content-type']?.split(';')[0].trim().toLowerCase(),
    fileName: req.headers['x-file-name'],
    kind: req.headers['x-document-kind'] || req.query.kind,
    data: req.body,
  });
  await createPreview(req.user.id, fields, res);
}

export async function quickAddPreview(req, res) {
  await createPreview(req.user.id, parseQuickAddText(req.body?.text, todayFor(req.user)), res);
}

export async function listDocumentPreviews(req, res) {
  const previews = await prisma.documentPreview.findMany({
    where: { userId: req.user.id, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json(previews.map(publicPreview));
}

export async function deleteDocumentPreview(req, res) {
  const removed = await prisma.documentPreview.deleteMany({ where: activePreview(req) });
  if (!removed.count) throw missing();
  res.status(204).end();
}

const name = z.string().trim().min(2).max(120);
const date = z.iso.date().refine((value) => value >= '1900-01-01' && value < '2200-01-01');
const amount = z.union([z.number(), z.string().regex(/^\d{1,9}(\.\d{1,2})?$/)])
  .pipe(z.coerce.number().positive().max(100_000_000).multipleOf(0.01));
const category = z.string().trim().min(1).max(80);
const direction = z.enum(['income', 'expense']);
const quickAdd = z.object({
  items: z.array(z.object({ description: name, amount, category, occurredAt: date, type: direction })).min(1).max(15),
});
const payslip = z.object({ employer: name, netPay: amount, payDate: date });
const bill = z.object({
  provider: name.max(100), amountDue: amount, dueDate: date, category,
  paymentStatus: z.enum(['due', 'paid']),
  frequency: z.enum(['one-time', 'weekly', 'fortnightly', 'monthly']).default('one-time'),
});
const receipt = z.object({ merchant: name, amount, occurredAt: date, category, type: direction });
const schemas = { quick_add: quickAdd, payslip, bill, invoice: bill, receipt, screenshot: receipt };

function confirmedEntries(user, kind, edited) {
  const parsed = schemas[kind].safeParse(edited);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_EXTRACTED_DATA', 'Check each name, category, date and positive amount (up to two decimal places).');
  }
  const data = parsed.data;
  const userId = user.id;
  const today = todayFor(user);
  const source = kind === 'quick_add' ? 'quick_add' : kind + '_upload';
  function posted(merchant, amount, type, category, day) {
    if (day > today) throw new AppError(400, 'FUTURE_TRANSACTION', 'Record completed transactions here. Add future payments to your plan.');
    return {
      userId, merchant, amount, type: type.toUpperCase(), source,
      category: cleanCategory(category, merchant, type),
      occurredAt: day === today ? new Date() : new Date(day),
      description: merchant,
    };
  }
  if (kind === 'quick_add') {
    return { rows: data.items.map((item) => posted(item.description, item.amount, item.type, item.category, item.occurredAt)) };
  }
  if (kind === 'payslip') return { rows: [posted(data.employer, data.netPay, 'income', 'Income', data.payDate)] };
  if (kind === 'bill' || kind === 'invoice') {
    if (data.paymentStatus === 'due') {
      if (Math.abs(daysBetween(today, data.dueDate)) > 366) {
        throw new AppError(400, 'DATE_OUT_OF_RANGE', 'Choose a due date within one year.');
      }
      const date = new Date(data.dueDate);
      return { schedule: {
        userId, name: data.provider, amount: data.amountDue, date, anchorDay: date.getUTCDate(),
        type: 'expense', category: cleanCategory(data.category, data.provider, 'expense'),
        frequency: data.frequency, confirmed: true, essential: true,
      } };
    }
    return { rows: [posted(data.provider, data.amountDue, 'expense', data.category, data.dueDate)] };
  }
  return { rows: [posted(data.merchant, data.amount, data.type, data.category, data.occurredAt)] };
}

export async function confirmExtractedDocument(req, res) {
  const result = await withBankLock(req.user.id, async (tx) => {
    const document = await tx.documentPreview.findFirst({ where: activePreview(req) });
    if (!document) throw missing();
    const { rows, schedule } = confirmedEntries(req.user, document.kind, req.body?.editedData ?? document.extractedData);

    if (schedule) {
      const userId = req.user.id;
      const demo = await tx.transaction.findFirst({ where: { userId, source: 'demo_balance' }, select: { id: true } });
      if (demo) throw new AppError(409, 'DEMO_ACTIVE', 'Disconnect the demo before scheduling a personal bill.');
    }

    // Claim the preview in the same transaction as the posting. Only one concurrent
    // submit can claim it, and a database failure leaves the preview available.
    const claimed = await tx.documentPreview.deleteMany({ where: activePreview(req) });
    if (!claimed.count) throw missing();
    if (schedule) return { saved: 1, schedule: await tx.schedule.create({ data: schedule }) };
    if (rows.length === 1) return { saved: 1, transactions: [await tx.transaction.create({ data: rows[0] })] };
    const created = await tx.transaction.createMany({ data: rows });
    return { saved: created.count };
  });
  res.status(201).json(result);
}
