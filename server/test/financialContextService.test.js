import { describe, expect, it } from 'vitest';
import { buildAiFinancialContext, buildMonthlyInsights, evaluatePurchase } from '../services/financialContextService.js';
import { asDay, addDays, localDate, monthBounds, occurrence, startOfDay } from '../services/calendar.js';
import { shiftEarnings } from '../services/forecast.js';
import { connectDemoBank } from '../services/bankProviders/mockBankProvider.js';

const now = new Date('2026-12-13T03:00:00Z');
const at = (offset) => new Date(now.getTime() + offset * 60000);
const plan = {
  balance: 900, balanceAt: at(-10), nextPayday: '2026-12-18', payAmount: 1400,
  frequency: 'weekly', confidence: 'confirmed',
};
const rent = {
  id: 'r', name: 'Rent', category: 'Housing', type: 'expense', amount: 300,
  date: '2026-12-14', frequency: 'weekly', essential: true, confirmed: true,
};
const tx = (merchant, category, amount, type = 'EXPENSE', occurredAt = now) =>
  ({ merchant, category, amount, type, occurredAt, createdAt: now, source: 'csv' });
const check = (overrides = {}, posted = []) => buildMonthlyInsights(posted, { now, plan, schedules: [rent], ...overrides });

describe('financial mode logic', () => {
  it('only reserves unpaid essential costs due before the next payday', () => {
    const result = check({ schedules: [
      rent,
      { ...rent, date: '2026-12-18' },
      { ...rent, essential: false },
      { ...rent, date: '2026-12-19' },
    ] }, [tx('Already paid', 'Housing', 200, 'EXPENSE', at(-20))]);
    expect(result.moneyMode).toMatchObject({
      name: 'Freedom Mode', protectedMoney: 300, currentBalance: 900,
      guiltFreeSpending: 600, recoveryGap: 0, daysUntilPayday: 5, dailySafe: 120, confirmedIncome: 0,
    });
    expect(result.futureCashflow.items).toEqual([{ label: 'Rent', amount: 300, date: '2026-12-14' }]);
    expect(result.forecast.days[1]).toMatchObject({ expenses: 600, balance: 300 });
    expect(result.forecast.days[5]).toMatchObject({ income: 1400, balance: 1400 });
  });

  it('charges rent exactly once when a bill is settled and a transaction posted', () => {
    const before = check().moneyMode;
    const after = check({ schedules: [{ ...rent, date: '2026-12-21' }] }, [tx('Rent', 'Housing', 300)]).moneyMode;
    expect(before.guiltFreeSpending).toBe(600);
    expect(after).toMatchObject({ currentBalance: 600, protectedMoney: 0, guiltFreeSpending: 600 });
  });

  it('counts subsequent transactions once, across month boundaries and same-day imports', () => {
    const history = [
      tx('Groceries', 'Groceries', 10.35, 'EXPENSE', new Date('2026-12-13')),
      tx('Old bill', 'Bills', 300, 'EXPENSE', new Date('2026-11-30')),
      tx('Future', 'Other', 600, 'EXPENSE', new Date('2026-12-14')),
      { ...tx('Bank', 'Dining', 100), source: 'linked_bank' },
      tx('Work', 'Income', 30.15, 'INCOME'),
    ];
    expect(check({ history }).moneyMode.currentBalance).toBe(919.8);
    const oldPlan = { ...plan, balanceAt: new Date('2026-11-29') };
    expect(check({ history, plan: oldPlan }).moneyMode.currentBalance).toBe(619.8);
  });

  it('supports Watch Mode, Recovery Mode and accurate purchase projections', () => {
    const watch = check({ plan: { ...plan, balance: 350.01 } });
    const recovery = check({ plan: { ...plan, balance: -200 } });
    expect(watch.moneyMode).toMatchObject({ name: 'Watch Mode', dailySafe: 10, guiltFreeSpending: 50.01 });
    expect(watch.moneyMode.reasons.join(' ')).toContain('Safe-to-spend money is low');
    expect(recovery.moneyMode).toMatchObject({ name: 'Recovery Mode', recoveryGap: 500, guiltFreeSpending: 0 });
    expect(recovery.moneyMode.survivalPriorities.join(' ')).toContain('Rent');
    const freedom = check();
    const purchase = evaluatePurchase(freedom, { amount: 180.23, category: 'shopping' });
    expect(purchase).toMatchObject({ affordable: true, remainingGuiltFree: 419.77 });
    expect(purchase.message).toContain('$419.77');
    expect(purchase.horizons.map((h) => h.days)).toEqual([7, 14, 30]);
    expect(purchase.horizons[0].balance).toBe(1819.77);
    expect(freedom.forecast.horizons[0].balance).toBe(2000);
    expect(evaluatePurchase(watch, { amount: 50.01 }).affordable).toBe(true);
    expect(evaluatePurchase(watch, { amount: 50.02 })).toMatchObject({ affordable: false, recoveryGap: 0.01 });
    expect(evaluatePurchase(recovery, { amount: 60 })).toMatchObject({ affordable: false, recoveryGap: 560 });
  });

  it('never approves purchases based only on ledger history', () => {
    const insights = buildMonthlyInsights([tx('Salary', 'Income', 1000, 'INCOME')], { now });
    expect(insights.moneyMode).toMatchObject({
      name: 'Setup Needed', protectedMoney: 0, protectedMoneyMissing: true, guiltFreeSpending: 0,
    });
    expect(insights.categoryWarning).toContain('Add rent, bills');
    expect(evaluatePurchase(insights, { amount: 900 })).toMatchObject({ ok: false, affordable: false });
    expect(buildMonthlyInsights([tx('Rent', 'Housing', 300)], { now }).moneyMode.protectedMoney).toBe(0);
  });

  it('uses only confirmed income and respects the lowest balance before later pay arrives', () => {
    const income = { ...rent, type: 'income', amount: 400, name: 'Work', date: '2026-12-15' };
    const schedules = [rent, income, { ...income, confirmed: false, amount: 700 }];
    const insights = check({ schedules, plan: { ...plan, balance: 250 } });
    expect(insights.moneyMode).toMatchObject({
      name: 'Recovery Mode', confirmedIncome: 400, projectedBalance: 350,
      timingBuffer: 400, recoveryGap: 50, guiltFreeSpending: 0, shortfallDate: '2026-12-14',
    });
    expect(insights.forecast.days[2]).toMatchObject({ balance: 350, estimatedBalance: 1050 });
    const early = check({ schedules: [rent, { ...income, date: '2026-12-13', amount: 200 }] });
    expect(early.moneyMode).toMatchObject({ confirmedIncome: 200, timingBuffer: 0, guiltFreeSpending: 800 });
  });

  it('supports shift earnings and keeps an unconfirmed payday out of confirmed projections', () => {
    const shift = { name: 'Cafe', date: '2026-12-13', hours: 5.5, hourlyRate: 23.45, multiplier: 1.25 };
    expect(shiftEarnings({ hours: 1.5, hourlyRate: 10.01 })).toBe(15.02);
    expect(shiftEarnings({ hours: 0.5, hourlyRate: 2.01 })).toBe(1.01);
    const insights = check({
      plan: { ...plan, confidence: 'uncertain' },
      shifts: [shift, { ...shift, confirmed: true }],
    });
    expect(insights.moneyMode).toMatchObject({ confirmedIncome: 161.22, guiltFreeSpending: 761.22 });
    expect(insights.forecast.horizons[0]).toMatchObject({ balance: 761.22, estimatedBalance: 2322.44 });
    expect(insights.forecast.days).toHaveLength(31);
  });

  it('skips a missing or invalid payment date without crediting the account', () => {
    const invalid = check({
      schedules: [{ ...rent, type: 'income', date: '2026-02-29' }],
      shifts: [{ name: 'Cafe', confirmed: true, hours: 8, hourlyRate: 20 }],
    });
    expect(invalid.moneyMode).toMatchObject({ confirmedIncome: 0, currentBalance: 900 });
    expect(invalid.forecast.days.slice(0, 5).every((day) => day.events.length === 0)).toBe(true);
  });

  it('carries overdue essentials, ignores expired income, and excludes payday from daily limits', () => {
    const due = { ...rent, date: '2026-12-12', frequency: 'one-time' };
    const overdue = check({
      plan: { ...plan, nextPayday: '2026-12-27' },
      schedules: [due, { ...due, type: 'income', amount: 500 }],
    });
    expect(overdue.moneyMode).toMatchObject({ protectedMoney: 300, confirmedIncome: 0, daysUntilPayday: 14, dailySafe: 42.85 });
    expect(overdue.forecast.days[0]).toMatchObject({ balance: 600, income: 0, expenses: 300 });
  });

  it('accepts a bank balance without enabling spending guidance when no payday is set', () => {
    const snapshot = { balance: 400, balanceAt: at(-10) };
    const partial = check({ plan: snapshot, schedules: [] });
    expect(partial.moneyMode).toMatchObject({ currentBalance: 400, hasBalance: true, status: 'setup', guiltFreeSpending: 0 });
    expect(evaluatePurchase(partial, { amount: 1 }).affordable).toBe(false);
    expect(partial.forecast.horizons[0].balance).toBe(400);
  });

  it('keeps pay and optional expenses visible in estimates without reserving them as essentials', () => {
    const result = check({
      plan: { ...plan, nextPayday: '2026-12-31', frequency: 'monthly' },
      schedules: [{ ...rent, date: '2026-12-31', frequency: 'monthly', amount: 100 }],
      shifts: [{ name: 'Weekend', hours: 3.33, hourlyRate: 25.49, multiplier: 1.5, date: '2026-12-14', confirmed: false }],
    });
    expect(result.moneyMode).toMatchObject({ protectedMoney: 0, confirmedIncome: 0, guiltFreeSpending: 900 });
    expect(result.forecast.horizons[0]).toMatchObject({ balance: 900, estimatedBalance: 1027.32 });
    expect(result.forecast.days[18]).toMatchObject({ income: 1400, expenses: 100, balance: 2200 });
  });

  it('sums every transaction in cents, including months with over 200 payments', () => {
    const rows = [tx('Salary', 'Income', 500, 'INCOME'), ...Array.from({ length: 201 }, () => tx('Cafe', 'Dining', 0.10))];
    const state = { now, plan, goals: [{ current: 0.10 }, { current: 0.20 }], debts: [{ balance: 12.05 }, { balance: 15.05 }] };
    const result = buildMonthlyInsights(rows, state);
    expect(result).toMatchObject({ currentSavings: 0.30, totalDebt: 27.10, monthlyIncome: 500, monthlyExpenses: 20.10,
      netSavings: 479.90, transactionCount: 202, moneyMode: { currentBalance: 1379.90 } });
    expect(buildAiFinancialContext(rows, state)).toContain('Current balance: 1379.90');
  });

  it('persists recurring dates across months and rolls passed paydays without inventing deposits', () => {
    const result = check({
      plan: { ...plan, nextPayday: '2026-12-13', frequency: 'fortnightly' },
      schedules: [{ ...rent, date: '2026-12-13' }],
    });
    expect(result.moneyMode).toMatchObject({ nextPayday: '2026-12-27', currentBalance: 900, protectedMoney: 600 });
    expect(result.forecast.days[14]).toMatchObject({ income: 1400, expenses: 300, balance: 1400 });
    expect(result.forecast.days[28]).toMatchObject({ income: 1400, expenses: 300, balance: 2200 });
    expect(result.forecast.horizons.at(-1).date).toBe('2027-01-12');
  });

  it('uses aggregate values in the AI context without leaking custom labels or merchants', () => {
    const context = buildAiFinancialContext([
      tx('private@example.com', 'account123', 10.25, 'EXPENSE', at(-20)),
    ], { now, plan: { ...plan, balance: 350 }, schedules: [{ ...rent, name: 'private address' }] });
    expect(context).toContain('Mode: Watch Mode');
    expect(context).toContain('Protected money: 300.00');
    expect(context).toContain('Safe to spend: 50.00');
    expect(context).not.toMatch(/private|account123|@/);
  });

  it('prioritises transaction review and reports category spending without double counting', () => {
    const result = buildMonthlyInsights([tx('everything', 'everything', 200), tx('Lunch', 'Dining', 10.01)], { now });
    expect(result.topSpendingCategory.category).toBe('Dining');
    expect(result.categoryWarning).toContain('review');
    expect(result.transactionCount).toBe(2);
    expect(result.spendingByCategory).toEqual([{ category: 'Uncategorised', amount: 200 }, { category: 'Dining', amount: 10.01 }]);
  });

  it('detects likely recurring charges from history without booking an unapproved bill', () => {
    const history = ['2026-10-31', '2026-11-30'].map((date) => tx('Netflix', 'Subscriptions', 20.55, 'EXPENSE', new Date(date)));
    const result = check({ history });
    expect(result.subscriptions).toEqual([{ merchant: 'Netflix', frequency: 'monthly', nextDate: '2026-12-31', amount: 20.55 }]);
    expect(result.moneyMode.protectedMoney).toBe(300);
  });

  it('warns of a future deficit even beyond this payday without changing current spendable money', () => {
    const schedules = [{ ...rent, amount: 2600, date: '2026-12-20', frequency: 'one-time' }];
    const result = check({ schedules });
    expect(result.moneyMode).toMatchObject({ status: 'freedom', guiltFreeSpending: 900 });
    expect(result.alerts[0]).toMatchObject({ type: 'recoveryAlert', message: expect.stringContaining('2026-12-20') });
    expect(check({ schedules, preferences: { recoveryAlert: false } }).alerts).toHaveLength(0);
  });

  it('generates only enabled, timely alerts for the active account', () => {
    const stale = { ...plan, balance: 320, balanceAt: new Date('2026-12-04'), nextPayday: '2026-12-15' };
    const expected = ['lowSafeAlert', 'paydayReminder', 'dataOutdatedReminder', 'billDueReminder'];
    expect(check({ plan: stale }).alerts.map((a) => a.type)).toEqual(expected);
    const preferences = Object.fromEntries(expected.map((key) => [key, false]));
    expect(check({ plan: stale, preferences }).alerts).toEqual([]);
    expect(check({ plan: { ...stale, balance: 5 }, preferences }).alerts[0].type).toBe('recoveryAlert');
  });
});

describe('demo bank projections', () => {
  it('keeps the synthetic bank balance separate from the ledger and savings', async () => {
    const account = await connectDemoBank('freedom');
    const marker = {
      type: 'SAVING', source: 'demo_balance', amount: account.balance, createdAt: account.connectedAt,
      description: 'Next payday: ' + account.nextPayday + '.',
    };
    const transactions = [marker, ...account.transactions.map((item) => ({ ...item, source: 'demo_bank' }))];
    const original = buildMonthlyInsights(transactions, { now: account.connectedAt });
    expect(original.moneyMode).toMatchObject({ status: 'freedom', protectedMoney: 672.60, guiltFreeSpending: 227.40, recoveryGap: 0 });
    expect(original.demoBank.connected).toBe(true);
    expect(original.confidence.level).toBe('High');
    expect(original.transactionCount).toBe(account.transactions.length);
    expect(original.savingsContribution).toBe(0);
    expect(original.importedTransactions).toBe(account.transactions.length);
  });
});

describe('local calendar math', () => {
  it('preserves monthly anchors including leap days', () => {
    expect(occurrence('2028-01-31', 'monthly')).toBe('2028-02-29');
    expect(occurrence('2028-02-29', 'monthly', 1, 31)).toBe('2028-03-31');
    expect(occurrence('2027-01-31', 'monthly', 2)).toBe('2027-03-31');
    expect(occurrence('2026-12-28', 'fortnightly')).toBe('2027-01-11');
    expect(occurrence('2026-12-28', 'one-time')).toBeNull();
    expect(asDay('2026-02-31')).toBeNull();
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('handles Sydney month start, end and DST without changing the number of calendar days', () => {
    const zone = 'Australia/Sydney';
    const instant = new Date('2026-09-30T15:00:00Z');
    expect(localDate(instant, zone)).toBe('2026-10-01');
    expect(monthBounds(instant, zone)).toEqual({
      start: new Date('2026-09-30T14:00:00Z'),
      end: new Date('2026-10-31T13:00:00Z'),
    });
    expect(startOfDay('2026-10-05', zone)).toEqual(new Date('2026-10-04T13:00:00Z'));
    const result = check({
      plan: { ...plan, balanceAt: instant, nextPayday: '2026-10-08' }, now: instant,
      schedules: [], preferences: { timezone: zone },
    });
    expect(result.moneyMode.daysUntilPayday).toBe(7);
  });
});
