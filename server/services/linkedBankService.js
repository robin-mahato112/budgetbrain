import { createHash } from 'node:crypto';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { createBasiqClient } from './bankProviders/basiq.js';
import { withBankLock } from './bankLock.js';
import { categorizeTransaction } from './transactionImportService.js';

const bank = createBasiqClient(env.BASIQ_API_KEY);
const source = 'linked_bank';
const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const invalidData = () => new AppError(502, 'INVALID_BANK_DATA', 'The bank supplied incomplete data. No transactions were imported.');
const conflict = () => new AppError(409, 'BANK_LINK_CHANGED', 'Your bank connection changed. Refresh and try again.');
const findLink = (userId, db = prisma) => db.bankLink.findUnique({ where: { userId } });

function checkUser(user) {
  if (!user.emailVerifiedAt) throw new AppError(403, 'EMAIL_UNVERIFIED', 'Verify your email in Settings before linking a bank.');
  if (user.preferences.currency !== 'AUD') throw new AppError(409, 'BANK_CURRENCY', 'Set your budget currency to AUD before linking an Australian account.');
}

async function checkDemo(tx, userId) {
  const demo = await tx.transaction.findFirst({ where: { userId, source: 'demo_balance' }, select: { id: true } });
  if (demo) throw new AppError(409, 'BANK_DEMO_ACTIVE', 'Disconnect the demo bank before linking an account.');
}

function view(link) {
  return {
    configured: bank.configured,
    started: Boolean(link),
    connected: Boolean(link?.accountId),
    balance: link?.balance == null ? null : Number(link.balance),
    syncedAt: link?.syncedAt ?? null,
  };
}

export async function bankStatus(user) {
  return { ...view(await findLink(user.id)), verified: Boolean(user.emailVerifiedAt), currency: user.preferences.currency };
}

export async function startConsent(user, manage = false) {
  checkUser(user);
  let link = await findLink(user.id);
  if (!link && manage) throw conflict();
  if (!link) {
    await checkDemo(prisma, user.id);
    const providerUserId = await bank.createUser(user.email);
    try {
      link = await withBankLock(user.id, async (tx) => {
        await checkDemo(tx, user.id);
        if (await findLink(user.id, tx)) throw conflict();
        return tx.bankLink.create({ data: { userId: user.id, providerUserId } });
      });
    } catch (error) {
      // Compensate if a concurrent connection won the reservation.
      await bank.deleteUser(providerUserId);
      throw error;
    }
  }
  return { url: await bank.consentUrl(link.providerUserId, manage) };
}

function amount(raw) {
  if (raw == null || !/^-?\d+(\.\d+)?$/.test(String(raw))) throw invalidData();
  const value = Number(raw);
  if (Math.abs(value) >= 1e10 || Math.abs(Math.round(value * 100) - value * 100) > 0.001) throw invalidData();
  return value;
}

async function eligibleAccounts(link) {
  const rows = await bank.accounts(link.providerUserId);
  return rows.filter((row) => row.status === 'available' && row.currency === 'AUD' && row.balance != null
    && typeof row.id === 'string' && ['transaction', 'savings'].includes(row.class?.type))
    .map((row) => {
      const balance = amount(row.balance);
      // Available funds may include a line of credit. Never add that to cash.
      return {
        id: row.id, key: digest(link.providerUserId, row.id),
        label: String(row.displayName || row.name || row.class.type).replace(/\d{5,}/g, '••••').slice(0, 80),
        balance: row.availableFunds == null ? balance : Math.min(balance, amount(row.availableFunds)),
        syncedAt: row.lastUpdated && new Date(row.lastUpdated),
      };
    });
}

export async function listLinkedAccounts(user) {
  checkUser(user);
  const link = await findLink(user.id);
  if (!link) throw conflict();
  const choices = await eligibleAccounts(link);
  return choices.map(({ key, label, balance }) => ({ key, label, balance }));
}

function entry(userId, accountId, row) {
  if (!row.id || row.account !== accountId || row.status !== 'posted' || (row.currency && row.currency !== 'AUD')) throw invalidData();
  const value = amount(row.amount);
  const occurredAt = new Date(row.postDate);
  if (!row.postDate || Number.isNaN(occurredAt.valueOf())) throw invalidData();
  const type = value > 0 ? 'INCOME' : 'EXPENSE';
  const description = (String(row.description || '').trim() || 'Bank transaction').slice(0, 500);
  return {
    userId, source, type, occurredAt, description, merchant: description.slice(0, 120),
    category: categorizeTransaction(description, type.toLowerCase()),
    amount: Math.abs(value),
    importKey: digest(source, accountId, row.id),
  };
}

export async function syncLinkedBank(user, selection) {
  checkUser(user);
  const link = await findLink(user.id);
  if (!link) throw conflict();
  const accounts = await eligibleAccounts(link);
  const selected = accounts.find((a) => link.accountId ? a.id === link.accountId : a.key === selection);
  if (!selected || (selection && selected.key !== selection)) {
    throw new AppError(409, 'BANK_ACCOUNT_UNAVAILABLE', 'Choose an available AUD savings or transaction account. Disconnect first to change accounts.');
  }
  const { id: accountId, balance, syncedAt } = selected;
  if (!syncedAt || !Number.isFinite(+syncedAt) || syncedAt > new Date(Date.now() + 60_000)) throw invalidData();
  const since = new Date(Date.now() - 89 * 86_400_000).toISOString().slice(0, 10);
  const earliest = new Date(since);
  const rows = await bank.transactions(link.providerUserId, accountId, since);
  const data = rows.filter((row) => row.status !== 'pending').map((row) => entry(user.id, accountId, row))
    .filter((row) => row.amount > 0 && row.occurredAt >= earliest);
  return withBankLock(user.id, async (tx) => {
    const current = await findLink(user.id, tx);
    if (current?.providerUserId !== link.providerUserId || (current.accountId && current.accountId !== accountId)
      || current.syncedAt > syncedAt) throw conflict();
    await checkDemo(tx, user.id);
    const { count } = await tx.transaction.createMany({ data, skipDuplicates: true });
    const updated = await tx.bankLink.update({
      where: { userId: user.id },
      data: { accountId, balance, syncedAt, currency: 'AUD' },
    });
    return { ...view(updated), imported: count };
  });
}

export async function disconnectLinkedBank(userId) {
  const link = await findLink(userId);
  if (!link) return;
  // Retain the local link on provider failure so deletion can be retried.
  await bank.deleteUser(link.providerUserId);
  await withBankLock(userId, async (tx) => {
    const current = await findLink(userId, tx);
    if (!current) return;
    if (current.providerUserId !== link.providerUserId) throw conflict();
    await tx.transaction.deleteMany({ where: { userId, source } });
    await tx.bankLink.delete({ where: { userId } });
  });
}
