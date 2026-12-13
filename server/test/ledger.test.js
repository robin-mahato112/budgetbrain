import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseTransactionCsv, categorizeTransaction, cleanCategory } from '../services/transactionImportService.js';
import { buildForecast } from '../services/forecast.js';

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  bankLink: { findUnique: vi.fn() },
  transaction: {
    findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), create: vi.fn(),
    createManyAndReturn: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn(),
  },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: db }));
const { connectBank } = await import('../services/bankSyncService.js');
const { listTransactions, createTransaction, updateTransaction, importTransactions, deleteTransaction } = await import('../controllers/ledgerController.js');
const user = { id: 'alice', preferences: { timezone: 'Australia/Sydney' } };
const params = { id: 'tx' };
const csv = 'date,description,amount,type\n';
const purchase = '2026-01-01,Woolworths,-22.30,expense';
const income = '2026-01-02,Cafe,1400.00,income';

function reply() {
  return { status: vi.fn().mockReturnThis(), json: vi.fn(), end: vi.fn() };
}

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (run) => run(db));
  db.transaction.findMany.mockResolvedValue([]);
  db.transaction.updateMany.mockResolvedValue({ count: 1 });
});

describe('transaction classification and imports', () => {
  it('applies transaction direction before matching merchant names', () => {
    expect(categorizeTransaction('Loan repayment', 'EXPENSE')).toBe('Debt');
    expect(categorizeTransaction('Cafe payment', 'INCOME')).toBe('Income');
    expect(categorizeTransaction('Current account fee', 'expense')).toBe('Other');
    expect(categorizeTransaction('Rent and fuel', 'expense')).toBe('Mixed / Needs Review');
    expect(cleanCategory('Emergency', 'Woolworths', 'expense')).toBe('Emergency');
    expect(cleanCategory('Income', 'Woolworths', 'expense')).toBe('Mixed / Needs Review');
  });

  it('parses quoted values and keeps the same IDs after reordering, case and decimal changes', () => {
    const quoted = '2026-01-03,"Cafe, ""East""",-1.23,expense';
    const rows = parseTransactionCsv(csv + [purchase, income, purchase, quoted].join('\r\n'), user.id);
    const repeated = parseTransactionCsv(csv + [quoted, income, purchase.replace('22.30', '22.3').toLowerCase(), purchase].join('\n'), user.id);
    expect(rows[3].description).toBe('Cafe, "East"');
    expect(rows[0].importKey).not.toBe(rows[2].importKey);
    expect(repeated.map((row) => row.importKey).sort()).toEqual(rows.map((row) => row.importKey).sort());
    const ids = parseTransactionCsv('date,description,amount,type,transaction_id\n' + purchase + ',a\n' + purchase + ',b', user.id);
    expect(ids[0].importKey).not.toBe(ids[1].importKey);
  });

  it.each([
    '2026-02-29,Rent,-80,expense',
    '2026-01-01,Rent,-.001,expense',
    '2026-01-01,Rent,-10,income',
    '2026-01-01,"Rent,-10,expense',
    '2026-01-01,Rent, room,-10,expense',
  ])('rejects corrupt records before writing %s', (row) => {
    expect(() => parseTransactionCsv(csv + row, user.id)).toThrow();
  });

  it('rejects the entire import if a future row would bypass the planner', async () => {
    const body = csv + purchase + '\n9999-12-31,Rent,-30,expense';
    await expect(importTransactions({ user, body }, reply())).rejects.toMatchObject({ code: 'FUTURE_PAYMENT' });
    expect(db.transaction.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('skips pre-migration rows and only counts rows really added by the unique constraint', async () => {
    const [oldRow] = parseTransactionCsv(csv + purchase, user.id);
    db.transaction.findMany.mockResolvedValue([oldRow]);
    db.transaction.createManyAndReturn.mockResolvedValueOnce([{ category: 'Income' }]).mockResolvedValueOnce([]);
    const request = { user, body: csv + purchase + '\n' + income };
    const first = reply();
    await importTransactions(request, first);
    expect(db.transaction.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: user.id, source: 'csv', importKey: null }) }));
    expect(db.transaction.createManyAndReturn.mock.calls[0][0]).toMatchObject({
      data: [expect.objectContaining({ userId: user.id, type: 'INCOME' })], skipDuplicates: true,
    });
    expect(first.json).toHaveBeenCalledWith({ imported: 1, skipped: 1, categories: { Income: 1 } });
    const again = reply();
    await importTransactions(request, again);
    expect(again.json).toHaveBeenCalledWith({ imported: 0, skipped: 2, categories: {} });
  });
});

describe('ledger actions', () => {
  const entry = {
    id: params.id, userId: user.id, merchant: 'Bakery', amount: 17, type: 'EXPENSE',
    category: 'Other', source: 'manual', occurredAt: new Date('2026-01-01T16:00:00Z'),
  };

  it('returns signed amounts and the local day without leaking internal keys', async () => {
    db.transaction.findMany.mockResolvedValue([{ ...entry, importKey: 'internal' }]);
    const response = reply();
    await listTransactions({ user, query: { search: 'bakery', offset: '50', limit: '25' } }, response);
    expect(db.transaction.findMany.mock.calls[0][0]).toMatchObject({
      where: { userId: user.id, source: { not: 'demo_balance' } }, skip: 50, take: 25,
    });
    const [row] = response.json.mock.calls[0][0];
    expect(row).toMatchObject({ amount: -17, type: 'expense', day: '2026-01-02' });
    expect(row).not.toHaveProperty('importKey');
    expect(row).not.toHaveProperty('userId');
  });

  it('limits a demo search to the sample plus entries created since the sync', async () => {
    const createdAt = new Date('2026-06-12T10:30:00Z');
    db.transaction.findFirst.mockResolvedValue({ createdAt });
    await listTransactions({ user, query: { search: 'bakery' } }, reply());
    expect(db.transaction.findMany.mock.calls[0][0].where).toMatchObject({
      userId: user.id, OR: expect.any(Array),
      AND: [{ OR: [{ source: 'demo_bank' }, { createdAt: { gt: createdAt } }] }],
    });
  });

  it('keeps SQL wildcards literal in a merchant search', async () => {
    await listTransactions({ user, query: { search: '12%_off' } }, reply());
    const where = db.transaction.findMany.mock.calls[0][0].where;
    expect(where.OR[0].merchant.contains).toBe('12\\%\\_off');
  });

  it('rejects a sub-cent entry and leaves the DB untouched', async () => {
    await expect(createTransaction({ user, body: { ...entry, amount: 0.001 } }, reply())).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
    expect(db.transaction.create).not.toHaveBeenCalled();
  });

  it('applies corrections by owner and preserves the exact posting timestamp', async () => {
    db.transaction.findFirst.mockResolvedValue(entry);
    const response = reply();
    await updateTransaction({ user, params, body: { category: 'Dining', amount: 19.95 } }, response);
    expect(db.transaction.updateMany.mock.calls[0][0].where).toMatchObject({ userId: user.id, id: params.id });
    expect(db.transaction.updateMany.mock.calls[0][0].data).not.toHaveProperty('occurredAt');
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ amount: -19.95, category: 'Dining' }));
    db.transaction.deleteMany.mockResolvedValue({ count: 0 });
    await expect(deleteTransaction({ user, params }, reply())).rejects.toMatchObject({ statusCode: 404 });
    expect(db.transaction.deleteMany.mock.calls[0][0].where).toMatchObject({ userId: user.id, id: params.id });
  });

  it('rejects owner reassignment and only allows label corrections on synced rows', async () => {
    db.transaction.findFirst.mockResolvedValue({ ...entry, source: 'linked_bank' });
    await expect(updateTransaction({ user, params, body: { userId: 'other' } }, reply())).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateTransaction({ user, params, body: { amount: 100 } }, reply())).rejects.toMatchObject({ statusCode: 409 });
    await updateTransaction({ user, params, body: { category: 'Dining' } }, reply());
    expect(db.transaction.updateMany).toHaveBeenCalledOnce();
    expect(db.transaction.updateMany.mock.calls[0][0].data).toEqual({ category: 'Dining' });
  });
});

describe('actual demo scenarios', () => {
  it.each([
    ['freedom', 'freedom', 227.4, 0], ['watch', 'watch', 80, 0], ['recovery', 'recovery', 0, 340],
    ['student', 'watch', 55, 0], ['renter', 'recovery', 0, 50],
  ])('uses %s fixture in the forecast and reconciles a later payment', async (scenario, status, safe, gap) => {
    const connection = await connectBank(user.id, scenario);
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(db.$queryRaw).toHaveBeenCalledOnce();
    const history = db.transaction.createMany.mock.calls[0][0].data;
    const now = new Date(connection.lastSyncedAt.getTime() + 1);
    const { moneyMode } = buildForecast(history, { now });
    expect(moneyMode).toMatchObject({ status, guiltFreeSpending: safe, recoveryGap: gap, nextPayday: connection.nextPayday });
    const later = { type: 'EXPENSE', amount: 25, source: 'manual', occurredAt: now };
    expect(buildForecast([...history, later], { now }).moneyMode.currentBalance).toBe(connection.balance - 25);
  });

  it('cannot replace a linked account or erase demo history after a bad selection', async () => {
    db.bankLink.findUnique.mockResolvedValue({ userId: user.id });
    await expect(connectBank(user.id, 'watch')).rejects.toMatchObject({ code: 'BANK_LINK_ACTIVE' });
    await expect(connectBank(user.id, 'invalid')).rejects.toMatchObject({ code: 'UNKNOWN_SCENARIO' });
    expect(db.transaction.deleteMany).not.toHaveBeenCalled();
  });
});
