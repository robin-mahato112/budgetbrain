import { beforeEach, describe, expect, it, vi } from 'vitest';
import { documents } from '../local/documents';
import { buildForecast } from '../../../server/services/forecast.js';

const now = new Date('2026-02-28T14:30:00.000Z'); // 1 March in Sydney.
const path = '/api/finance/documents';
let state;
const call = (method, suffix, data, params, at = now) => documents(state, method, path + suffix, data, params, at);
const upload = (kind, content, filename = 'record.txt', type = 'text/plain') =>
  call('POST', '/upload', new File([content], filename, { type }), { kind });
const quick = text => call('POST', '/quick-add', { text });
const confirm = (item, editedData) => call('POST', '/' + item.id + '/confirm', { editedData });

describe('Browser document previews', () => {
  beforeEach(() => {
    state = { transactions: [], schedules: [], documents: [], preferences: { timezone: 'Australia/Sydney' } };
  });

  it('previews multiple local dates and posts only the reviewed items once', async () => {
    const draft = await quick('I got paid $1,250.25 from work and paid $25 for lunch yesterday.');
    expect(draft).toMatchObject({ status: 'NEEDS_CONFIRMATION', kind: 'quick_add', extractedData: { items: [
      { amount: 1250.25, type: 'income', occurredAt: '2026-03-01' },
      { amount: 25, type: 'expense', occurredAt: '2026-02-28' },
    ] } });
    draft.extractedData.items[0].description = '  Cafe  ';
    expect((await call('GET', ''))[0].extractedData.items[0].description).toBe('Work');
    expect(state.transactions).toHaveLength(0);
    expect(await confirm(draft, draft.extractedData)).toEqual({ saved: 2 });
    expect(state.transactions).toMatchObject([
      { merchant: 'Cafe', type: 'INCOME', source: 'document', category: 'Income', amount: 1250.25, occurredAt: now.toISOString() },
      { merchant: 'Lunch', type: 'EXPENSE', category: 'Dining', amount: 25, occurredAt: '2026-02-28T00:00:00.000Z' },
    ]);
    await expect(confirm(draft)).rejects.toMatchObject({ statusCode: 404 });
    expect(state.transactions).toHaveLength(2);
    expect(state.documents).toHaveLength(0);
  });

  it('preserves the preview without partial writes if any row is invalid', async () => {
    const draft = await quick('Coffee $5, lunch $18');
    const [one, two] = draft.extractedData.items;
    for (const bad of [{ amount: '0.001' }, { amount: 0 }, { amount: 100000001 }, { amount: '1e3' }, { type: 'saving' },
      { category: '' }, { description: ' ' }, { occurredAt: '2026-02-30' }, { occurredAt: '2026-03-02' }]) {
      await expect(confirm(draft, { items: [one, { ...two, ...bad }] })).rejects.toThrow();
    }
    expect(state.transactions).toHaveLength(0);
    expect(state.documents).toHaveLength(1);
    await expect(confirm(draft)).resolves.toEqual({ saved: 2 });
  });

  it('extracts text and applies an edited receipt to the live balance', async () => {
    state.plan = { balance: 100, balanceAt: now.toISOString(), nextPayday: '2026-03-05' };
    const draft = await upload('receipt', 'Woolworths\n01/03/2026\nSubtotal $20\nTotal $22.40\nRef ABC-REF');
    expect(draft).toMatchObject({ extractionStatus: 'TEXT_EXTRACTED', extractedData: {
      amount: 22.4, merchant: 'Woolworths', occurredAt: '2026-03-01', category: 'Groceries',
    } });
    expect(JSON.stringify(state)).not.toContain('ABC-REF');
    expect(await confirm(draft, { ...draft.extractedData, amount: '22.10' })).toMatchObject({
      saved: 1, transactions: [{ amount: 22.1, type: 'EXPENSE' }],
    });
    expect(buildForecast(state.transactions, { ...state, now }).moneyMode.currentBalance).toBe(77.9);
  });

  it('posts net pay only and asks for missing details', async () => {
    const draft = await upload('payslip', 'Employer: Cafe\nPay date 2026-03-01\nGross pay $850\nPAYG $150');
    await expect(confirm(draft)).rejects.toThrow(/positive amount/);
    const result = await confirm(draft, { ...draft.extractedData, netPay: '700' });
    expect(result.transactions).toMatchObject([{ merchant: 'Cafe', type: 'INCOME', category: 'Income', amount: 700 }]);
    expect(JSON.stringify(state)).not.toContain('grossPay');
  });

  it('schedules an unpaid bill and posts a paid invoice', async () => {
    const bill = await upload('bill', 'Provider: Telstra\nDue 31/03/2026\nMonthly\nAmount due $65');
    await expect(confirm(bill, { ...bill.extractedData, dueDate: '2028-03-31' })).rejects.toThrow(/within one year/);
    state.transactions.push({ source: 'demo_balance' });
    await expect(confirm(bill)).rejects.toThrow(/Disconnect/);
    state.transactions = [];
    const result = await confirm(bill);
    expect(result.schedule).toMatchObject({ name: 'Telstra', amount: 65, anchorDay: 31, date: '2026-03-31',
      type: 'expense', category: 'Bills', frequency: 'monthly', confirmed: true, essential: true });
    expect(state.transactions).toHaveLength(0);
    const paid = await upload('invoice', 'Provider: Example\nPaid in full 28/02/2026\nAmount paid $17');
    await confirm(paid);
    expect(state.transactions).toMatchObject([{ merchant: 'Example', amount: 17, type: 'EXPENSE' }]);
    expect(state.schedules).toHaveLength(1);
  });

  it('allows manual confirmation for images and PDFs without retaining original files', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
    try {
      for (const [kind, filename, type] of [['screenshot', 'example.jpg', 'image/jpeg'], ['receipt', 'scan.pdf', 'application/pdf']]) {
        const preview = await upload(kind, 'private bytes', filename, type);
        expect(preview).toMatchObject({ extractionStatus: 'MANUAL_FALLBACK', kind, fileName: filename });
        expect(JSON.stringify(state)).not.toContain('private bytes');
        await expect(confirm(preview)).rejects.toThrow();
        await confirm(preview, { ...preview.extractedData, merchant: 'Market', amount: 25, occurredAt: '2026-03-01' });
      }
      expect(state.transactions).toHaveLength(2);
      expect(fetch).not.toHaveBeenCalled();
    } finally { fetch.mockRestore(); }
  });

  it('rejects invalid files, invalid kinds and ambiguous sentences', async () => {
    await expect(upload('receipt', '')).rejects.toThrow(/non-empty/);
    await expect(upload('receipt', 'a\0b')).rejects.toThrow(/UTF-8/);
    await expect(upload('receipt', new Uint8Array([255]))).rejects.toThrow(/UTF-8/);
    await expect(upload('receipt', 'a'.repeat(131073))).rejects.toThrow(/128 KB/);
    await expect(upload('receipt', 'test', 'foo.csv', 'text/csv')).rejects.toThrow(/Transactions/);
    await expect(upload('statement', 'Cafe $12')).rejects.toThrow(/document type/);
    await expect(quick('Coffee $4 lunch $15')).rejects.toThrow(/one payment/);
    expect(state.documents).toHaveLength(0);
  });

  it('lists newest first, discards and expires previews at 24 hours', async () => {
    const first = await quick('Coffee $4');
    const second = await quick('Groceries $45');
    expect(await call('GET', '')).toEqual([second, first]);
    await call('DELETE', '/' + second.id);
    await expect(confirm(second)).rejects.toThrow(/expired/);
    const tomorrow = new Date(first.expiresAt);
    expect(tomorrow.getTime() - now.getTime()).toBe(86400000);
    await expect(call('POST', '/' + first.id + '/confirm', {}, {}, tomorrow)).rejects.toThrow(/expired/);
    expect(state.documents).toHaveLength(0);
    expect(state.transactions).toHaveLength(0);
  });
});
