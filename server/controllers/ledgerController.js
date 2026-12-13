import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { transactionCreateSchema } from '../validation/schemas.js';
import { localDate } from '../services/calendar.js';
import { transactionDay } from '../services/forecast.js';
import { preferencesFor } from '../services/preferences.js';
import {
  cleanCategory, csvKeyFactory, isUnclearDescription, parseTransactionCsv,
} from '../services/transactionImportService.js';

const listSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(10000000).default(0),
  search: z.string().trim().max(120).refine((text) => !text.includes('\0')).default(''),
});
const updateSchema = transactionCreateSchema.partial().refine((data) => Object.keys(data).length > 0);
const notFound = () => new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
const owned = (req) => ({ id: req.params.id, userId: req.user.id, source: { not: 'demo_balance' } });

function ledgerRow(item, timezone) {
  const type = item.type.toLowerCase();
  const day = transactionDay(item, timezone);
  return {
    id: item.id,
    merchant: item.merchant,
    description: item.description,
    category: cleanCategory(item.category, item.description || item.merchant, type),
    type,
    amount: type === 'income' ? Number(item.amount) : -Number(item.amount),
    source: item.source,
    occurredAt: item.occurredAt,
    day,
  };
}

export async function listTransactions(req, res) {
  const params = listSchema.safeParse(req.query);
  if (!params.success) throw new AppError(400, 'INVALID_SEARCH', 'Invalid transaction search or page');
  const { limit, offset, search } = params.data;
  // Prisma uses ILIKE on PostgreSQL. Search for literal card references and names.
  const match = { contains: search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' };
  // Align the ledger with the sample shown on the dashboard. New entries remain
  // available for testing how further spending affects the snapshot.
  const demo = await prisma.transaction.findFirst({
    where: { userId: req.user.id, source: 'demo_balance' },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  const transactions = await prisma.transaction.findMany({
    where: {
      userId: req.user.id,
      source: { not: 'demo_balance' },
      ...(demo ? { AND: [{ OR: [{ source: 'demo_bank' }, { createdAt: { gt: demo.createdAt } }] }] } : {}),
      ...(search ? { OR: [{ merchant: match }, { category: match }, { description: match }] } : {}),
    },
    orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    skip: offset,
  });
  const { timezone } = preferencesFor(req.user);
  res.json(transactions.map((item) => ledgerRow(item, timezone)));
}

function toData(input, timezone) {
  const { merchant, description, occurredAt } = input;
  const amount = Number(input.amount);
  const type = input.type.toLowerCase();
  if (isUnclearDescription(merchant)) {
    throw new AppError(400, 'UNCLEAR_TRANSACTION_DESCRIPTION', 'Please enter a clearer description, like Lunch, Rent, or Salary.');
  }
  if (amount !== Number(amount.toFixed(2)) || amount < 0.01) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Enter an amount of at least 0.01 with up to two decimal places.');
  }
  const when = occurredAt || new Date();
  const today = localDate(new Date(), timezone);
  const dateOnly = when.toISOString().endsWith('T00:00:00.000Z');
  const day = dateOnly ? when.toISOString().slice(0, 10) : localDate(when, timezone);
  if (day > today) throw new AppError(400, 'FUTURE_PAYMENT', 'Use the planner for future income or expenses.');
  return {
    merchant: merchant.trim(),
    description: description?.trim() || null,
    amount,
    category: cleanCategory(input.category, description || merchant, type),
    type: type.toUpperCase(),
    occurredAt: dateOnly && day === today ? new Date() : when,
  };
}

export async function createTransaction(req, res) {
  const { timezone } = preferencesFor(req.user);
  const transaction = await prisma.transaction.create({
    data: { ...toData(req.body, timezone), userId: req.user.id, source: 'manual' },
  });
  res.status(201).json(ledgerRow(transaction, timezone));
}

export async function updateTransaction(req, res) {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, 'INVALID_TRANSACTION', 'Check the transaction fields before saving.');
  const existing = await prisma.transaction.findFirst({ where: owned(req) });
  if (!existing) throw notFound();
  const { timezone } = preferencesFor(req.user);
  const patch = parsed.data;
  let data;
  if (['linked_bank', 'demo_bank'].includes(existing.source)) {
    if (!patch.category || Object.keys(patch).length !== 1) {
      throw new AppError(409, 'SYNCED_TRANSACTION', 'Only the category can be changed on a synced transaction.');
    }
    data = { category: cleanCategory(patch.category, existing.merchant, existing.type) };
  } else {
    const next = { ...existing, ...patch };
    if (patch.type && patch.type.toUpperCase() !== existing.type && !patch.category) next.category = '';
    data = toData(next, timezone);
    if (!patch.occurredAt) delete data.occurredAt;
  }
  const changed = await prisma.transaction.updateMany({ where: owned(req), data });
  if (!changed.count) throw notFound();
  res.json(ledgerRow({ ...existing, ...data }, timezone));
}

export async function deleteTransaction(req, res) {
  const removed = await prisma.transaction.deleteMany({
    where: { ...owned(req), source: { notIn: ['demo_balance', 'demo_bank', 'linked_bank'] } },
  });
  if (!removed.count) throw notFound();
  res.status(204).end();
}

export async function importTransactions(req, res) {
  const userId = req.user.id;
  const rows = parseTransactionCsv(req.body, userId);
  const today = localDate(new Date(), preferencesFor(req.user).timezone);
  const future = rows.findIndex((row) => row.occurredAt.toISOString().slice(0, 10) > today);
  if (future !== -1) {
    throw new AppError(400, 'FUTURE_PAYMENT', `Row ${future + 2} is in the future. Add upcoming payments to the planner.`);
  }
  // Pre-migration CSV transactions have no importKey. Match them by date and
  // original content so the first import after upgrading is duplicate-safe too.
  const legacyRows = await prisma.transaction.findMany({
    where: { userId, source: 'csv', importKey: null, occurredAt: { in: rows.map((row) => row.occurredAt) } },
    select: { occurredAt: true, type: true, amount: true, merchant: true, description: true },
  });
  const keyFor = csvKeyFactory();
  const legacy = new Set(legacyRows.map((row) => keyFor(row)));
  const data = rows.filter((row) => !legacy.has(row.importKey));
  const added = data.length ? await prisma.transaction.createManyAndReturn({
    data,
    skipDuplicates: true,
    select: { category: true },
  }) : [];
  const categories = {};
  for (const { category } of added) categories[category] = (categories[category] || 0) + 1;
  res.status(added.length ? 201 : 200).json({
    imported: added.length, skipped: rows.length - added.length, categories,
  });
}
