import { describe, expect, it } from 'vitest';
import { ledger } from '../local/ledger.js';
import { buildMonthlyInsights } from '../../../server/services/financialContextService.js';

const now = new Date('2026-10-03T15:01:02.123Z'); // 4 October in Sydney.
const path = '/api/finance/transactions';
const expense = { merchant: '  City cafe ', description: ' Lunch ', category: 'dining', amount: '13.99', type: 'expense' };
const csvHeader = 'date,description,amount,type\n';
const purchase = '2026-10-03,"Cafe, ""West""",-19.50,expense';
const income = '2026-10-02,Salary,1240,credit';

function fixture() {
  const state = { transactions: [], preferences: { timezone: 'Australia/Sydney' } };
  return {
    state,
    create: data => ledger(state, 'POST', path, { ...expense, ...data }, {}, now),
    update: (id, data) => ledger(state, 'PATCH', path + '/' + id, data, {}, now),
    remove: id => ledger(state, 'DELETE', path + '/' + id, undefined, {}, now),
    list: params => ledger(state, 'GET', path, undefined, params, now),
    upload: text => ledger(state, 'POST', path + '/import', text, {}, now),
  };
}

describe('local ledger', () => {
  it('stores unsigned rows and returns normalized signed views without exposing internal fields', () => {
    const { state, create, update, remove, list } = fixture();
    const row = create({ occurredAt: '2026-10-04' });
    expect(row).toEqual({
      id: expect.any(String), category: 'Dining', type: 'expense', amount: -13.99, source: 'manual',
      merchant: 'City cafe', description: 'Lunch', occurredAt: now.toISOString(), day: '2026-10-04',
    });
    expect(state.transactions[0]).toMatchObject({ type: 'EXPENSE', amount: 13.99, createdAt: now.toISOString() });
    expect(update(row.id, { type: 'income', amount: 100 })).toMatchObject({ category: 'Income', amount: 100 });
    expect(update(row.id, { type: 'saving' })).toMatchObject({ category: 'Savings', amount: -100 });
    expect(update(row.id, { type: 'expense', description: null })).toMatchObject({ category: 'Dining', amount: -100 });
    expect(list()[0].occurredAt).toBe(now.toISOString());
    expect(remove(row.id)).toBeUndefined();
    expect(list()).toEqual([]);
    expect(() => remove(row.id)).toThrow('Transaction not found');
  });

  it('uses local days for timestamps and preserves date-only history across timezone changes', () => {
    const { state, create, list, update } = fixture();
    const first = create({ occurredAt: '2026-10-02' });
    const second = create({ occurredAt: '2026-10-02T23:30:00-05:00' });
    expect(second.day).toBe('2026-10-03');
    expect(update(second.id, { amount: 20 }).occurredAt).toBe('2026-10-03T04:30:00.000Z');
    state.preferences.timezone = 'America/Los_Angeles';
    expect(list().map(row => [row.id, row.day])).toEqual([[second.id, '2026-10-02'], [first.id, '2026-10-02']]);
    expect(() => create({ occurredAt: '2026-10-04' })).toThrow('planner');
  });

  it('filters literal searches before paging, sorting by event time, creation time and ID', () => {
    const { state, create, list } = fixture();
    create({ merchant: 'Shop 10%_off', occurredAt: '2026-09-02' });
    create({ merchant: 'Shop 100 off', description: 'Weekend', occurredAt: '2026-09-04' });
    create({ merchant: 'Shop', description: '10%_OFF', occurredAt: '2026-09-03' });
    expect(list({ search: '  %_off ', limit: '1', offset: '1' }).map(row => row.day)).toEqual(['2026-09-02']);
    expect(list({ search: 'DINING', limit: 2 }).map(row => row.day)).toEqual(['2026-09-04', '2026-09-03']);
    state.transactions.push({ ...state.transactions[1], id: 'z', createdAt: now.toISOString() });
    expect(list()[0].id).toBe('z');
    state.transactions[1].createdAt = new Date(+now + 10).toISOString();
    expect(list()[0].id).toBe(state.transactions[1].id);
    for (const params of [{ limit: 0 }, { limit: 201 }, { offset: -1 }, { offset: 0.5 }, { search: 'bad\0' }]) {
      expect(() => list(params)).toThrow('Invalid transaction search');
    }
  });

  it('keeps pre-demo and balance rows hidden and restricts changes to synced transactions', () => {
    const { state, create, list, update, remove } = fixture();
    create();
    const row = state.transactions[0];
    const stamp = new Date(+now + 1).toISOString();
    state.transactions.push({ ...row, id: 'snapshot', source: 'demo_balance', createdAt: stamp },
      { ...row, id: 'bank', source: 'demo_bank' }, { ...row, id: 'later', createdAt: new Date(+now + 2).toISOString() });
    expect(list().map(item => item.id)).toEqual(['later', 'bank']);
    expect(() => update('snapshot', { category: 'Bills' })).toThrow('not found');
    expect(() => remove('snapshot')).toThrow('not found');
    for (const source of ['demo_bank', 'linked_bank']) {
      state.transactions[2].source = source;
      expect(update('bank', { category: 'Bills' }).category).toBe('Bills');
      expect(() => update('bank', { amount: 1 })).toThrow('Only the category');
      expect(() => remove('bank')).toThrow('not found');
    }
  });

  it('rejects invalid or future payments and ownership changes without mutating prior entries', () => {
    const { state, create, update } = fixture();
    const { id } = create();
    const before = JSON.stringify(state);
    for (const invalid of [
      { id: 'replaced' }, { source: 'demo_bank' }, { userId: 'other' }, { merchant: 'X' }, { category: '' },
      { description: 'A'.repeat(501) }, { type: 'refund' }, { amount: 0 }, { amount: -1 }, { amount: 1.001 },
      { amount: Infinity }, { amount: 100000001 }, { occurredAt: '2026-02-29' }, { occurredAt: '2026-10-05' },
    ]) {
      expect(() => create(invalid)).toThrow();
      expect(() => update(id, invalid)).toThrow();
    }
    expect(() => update(id, {})).toThrow();
    expect(JSON.stringify(state)).toBe(before);
  });

  it('feeds the shared monthly analysis and reconciles a new purchase against the opening balance', () => {
    const { state, create, remove } = fixture();
    const { id } = create();
    const analyze = () => buildMonthlyInsights(state.transactions, {
      ...state, history: state.transactions, now,
      plan: { balance: 100, balanceAt: new Date(+now - 1000).toISOString(), nextPayday: '2026-10-09' },
    });
    expect(analyze().monthlyExpenses).toBe(13.99);
    expect(analyze().moneyMode.currentBalance).toBe(86.01);
    remove(id);
    expect(analyze().moneyMode.currentBalance).toBe(100);
  });
});

describe('local CSV statements', () => {
  it('keeps repeated purchases within a statement and skips normalized duplicates after a reload or edit', () => {
    const { state, upload, list, update } = fixture();
    expect(upload('\uFEFF' + csvHeader + [purchase, income, purchase].join('\r\n'))).toEqual({
      imported: 3, skipped: 0, categories: { Dining: 2, Income: 1 },
    });
    expect(list()[0]).toMatchObject({ description: 'Cafe, "West"', amount: -19.5 });
    expect(list()[0]).not.toHaveProperty('importKey');
    expect(JSON.parse(state.transactions[0].importKey)[0]).toBe('csv');
    update(list()[0].id, { amount: 15 });
    state.transactions = JSON.parse(JSON.stringify(state.transactions));
    expect(upload(csvHeader + [income, purchase.toLowerCase().replace('19.50', '19.5'), purchase].join('\n')))
      .toEqual({ imported: 0, skipped: 3, categories: {} });
    expect(list()).toHaveLength(3);
  });

  it('deduplicates bank-issued IDs across and within files and matches old rows missing a key', () => {
    const { state, upload } = fixture();
    const header = 'date,description,amount,type,transaction_id\n';
    expect(upload(header + [purchase + ',abc', purchase + ',abc', purchase + ',def'].join('\n')))
      .toEqual({ imported: 2, skipped: 1, categories: { Dining: 2 } });
    expect(upload(header + income + ',abc').skipped).toBe(1);
    delete state.transactions[0].importKey;
    expect(upload(csvHeader + purchase).skipped).toBe(1);
  });

  it('rejects future, oversized or malformed imports atomically', () => {
    const { state, upload } = fixture();
    for (const bad of ['2026-10-05,Future,1,credit', '2026-02-29,Invalid,-2,expense',
      '2026-10-01,Salary,-2,income', '2026-10-01,"Lunch,-1,expense']) {
      expect(() => upload(csvHeader + purchase + '\n' + bad)).toThrow(/row 3/i);
    }
    expect(() => upload(csvHeader + Array(501).fill(purchase).join('\n'))).toThrow('500');
    expect(() => upload('é'.repeat(131073))).toThrow('256 KB');
    expect(state.transactions).toHaveLength(0);
  });
});
