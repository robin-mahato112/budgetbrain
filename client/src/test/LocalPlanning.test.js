import { beforeEach, describe, expect, it } from 'vitest';
import { planning } from '../local/planning.js';
import { buildForecast } from '../../../server/services/forecast.js';

const now = new Date('2026-01-30T14:00:00.000Z'); // 31 January in Sydney.
const today = '2026-01-31';
const plan = { balance: 200, nextPayday: '2026-02-05', frequency: 'monthly', payAmount: 900, confidence: 'confirmed' };
const rent = {
  date: '2026-02-02', name: 'Rent', type: 'expense', category: 'Housing', amount: 300,
  essential: true, confirmed: true, frequency: 'one-time',
};
const shift = { date: '2026-02-01', name: 'Cafe', hours: 6, hourlyRate: 30, multiplier: 1, confirmed: true };
let state;
const send = (method, path, data, at = now) => planning(state, method, '/api/finance/' + path, data, at);
const insights = (at = now) => buildForecast(state.transactions, { ...state, now: at });
const settle = (path, expectedDate, at = now) => send('POST', path + '/settle', { expectedDate }, at);

describe('Browser-local planning', () => {
  beforeEach(() => {
    state = { preferences: { timezone: 'Australia/Sydney' }, plan: null, schedules: [], shifts: [], transactions: [] };
  });

  it('uses account dates and preserves the last day anchor through payday edits and retries', () => {
    const due = { ...plan, nextPayday: today };
    expect(send('PATCH', 'plan', due)).toEqual({ saved: true });
    expect(state.plan).toEqual({ ...due, balanceAt: now.toISOString(), anchorDay: 31 });
    expect(state.transactions).toHaveLength(0);
    expect(settle('plan', today)).toEqual({ settled: true, next: '2026-02-28', recorded: true });
    expect(insights().moneyMode.currentBalance).toBe(1100);
    expect(() => settle('plan', today)).toThrow(/changed/);
    expect(() => settle('plan', '2026-02-28')).toThrow(/Wait for your payday/);
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]).toMatchObject({ merchant: 'Payday', amount: 900, type: 'INCOME', source: 'manual' });
    send('PATCH', 'plan', { ...plan, balance: 1100, payAmount: 950, nextPayday: '2026-02-28' }, new Date('2026-02-01T02:00:00Z'));
    expect(state.plan.anchorDay).toBe(31);
    expect(settle('plan', '2026-02-28', new Date('2026-02-28T01:00:00Z')).next).toBe('2026-03-31');
    expect(state.transactions.map((t) => t.amount)).toEqual([950, 900]);
  });

  it('prevents recording a missing or zero-value payday', () => {
    expect(() => settle('plan', today)).toThrow(/no longer exists/);
    send('PATCH', 'plan', { ...plan, nextPayday: today, payAmount: 0 });
    const before = JSON.stringify(state);
    expect(() => settle('plan', today)).toThrow(/amount/);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('respects the saved timezone when a weekly payday falls on a different local date', () => {
    state.preferences.timezone = 'Australia/Perth';
    send('PATCH', 'plan', { ...plan, frequency: 'weekly', nextPayday: today });
    expect(() => settle('plan', today)).toThrow(/Wait for your payday/);
    expect(settle('plan', today, new Date('2026-01-30T16:00:00Z')).next).toBe('2026-02-07');
  });

  it('separates optional expenses and estimated deposits from protected spending', () => {
    send('PATCH', 'plan', plan);
    send('POST', 'schedules', { ...rent, essential: false, amount: 50 });
    send('POST', 'schedules', { ...rent, name: '  Tutoring ', category: 'Income', type: 'income', date: today,
      amount: 35, confirmed: false, essential: false });
    expect(insights().moneyMode).toMatchObject({ protectedMoney: 0, confirmedIncome: 0, guiltFreeSpending: 200 });
    expect(insights().forecast.days[2]).toMatchObject({ balance: 150, estimatedBalance: 185 });
    const cost = 'schedules/' + state.schedules[0].id;
    const income = 'schedules/' + state.schedules[1].id;
    send('PATCH', cost, { ...rent, amount: 50 });
    expect(insights().moneyMode.protectedMoney).toBe(50);
    expect(settle(income, today).next).toBeNull();
    expect(settle(cost, rent.date).next).toBeNull();
    expect(insights().moneyMode.currentBalance).toBe(185);
    expect(state.schedules).toHaveLength(0);
    expect(state.transactions).toMatchObject([
      { amount: 50, type: 'EXPENSE', category: 'Housing', merchant: 'Rent' },
      { amount: 35, type: 'INCOME', category: 'Income', merchant: 'Tutoring' },
    ]);
    expect(() => settle(cost, rent.date)).toThrow(/no longer exists/);
    expect(state.transactions).toHaveLength(2);
  });

  it('advances recurring costs exactly once, preserves a month-end anchor and keeps posted payments on deletion', () => {
    const monthly = { ...rent, date: today, frequency: 'monthly' };
    send('POST', 'schedules', monthly);
    const path = 'schedules/' + state.schedules[0].id;
    expect(settle(path, today).next).toBe('2026-02-28');
    expect(() => settle(path, today)).toThrow(/changed/);
    send('PATCH', path, { ...monthly, amount: 310, date: '2026-02-28' });
    expect(settle(path, '2026-02-28').next).toBe('2026-03-31');
    send('PATCH', path, { ...monthly, frequency: 'fortnightly', date: '2026-03-03' });
    expect(settle(path, '2026-03-03').next).toBe('2026-03-17');
    expect(send('DELETE', path)).toEqual({ removed: true });
    expect(() => send('DELETE', path)).toThrow(/no longer exists/);
    expect(state.transactions.map((t) => t.amount)).toEqual([300, 310, 300]);
    expect(state.schedules).toHaveLength(0);
  });

  it('recalculates after shortened or cancelled shifts without posting a transaction', () => {
    send('PATCH', 'plan', plan);
    send('POST', 'schedules', rent);
    send('POST', 'shifts', shift);
    const path = 'shifts/' + state.shifts[0].id;
    const status = (cancelled, expectedDate = shift.date) => send('PATCH', path + '/status', { expectedDate, cancelled });
    expect(insights().moneyMode.guiltFreeSpending).toBe(80);
    expect(() => status(true, today)).toThrow(/changed/);
    expect(() => status('true')).toThrow(/status/);
    expect(status(true)).toEqual({ cancelled: true });
    status(true);
    expect(insights().moneyMode.recoveryGap).toBe(100);
    expect(() => settle(path, shift.date)).toThrow(/Restore/);
    expect(() => send('PATCH', path, { ...shift, hours: 3 })).toThrow(/Restore/);
    status(false);
    expect(state.shifts[0].confirmed).toBe(true);
    send('PATCH', path, { ...shift, hours: 3 });
    expect(insights().moneyMode.recoveryGap).toBe(10);
    expect(state.transactions).toHaveLength(0);
    send('PATCH', path, { ...shift, confirmed: false, hours: 7.5, hourlyRate: 30.25, multiplier: 1.5 });
    status(true);
    status(false);
    expect(state.shifts[0].confirmed).toBe(false);
    expect(insights().moneyMode.confirmedIncome).toBe(0);
    expect(settle(path, shift.date).next).toBeNull();
    expect(() => settle(path, shift.date)).toThrow(/no longer exists/);
    expect(state.transactions).toMatchObject([{ amount: 340.31, merchant: 'Cafe', type: 'INCOME', source: 'manual' }]);
    expect(state.shifts).toHaveLength(0);
  });

  it('rejects malformed, out-of-range and unexpected writes before changing state', () => {
    const before = JSON.stringify(state);
    const bad = [
      ['PATCH', 'plan', { ...plan, nextPayday: '2026-01-30' }],
      ['PATCH', 'plan', { ...plan, nextPayday: '2027-03-31' }],
      ['PATCH', 'plan', { ...plan, balance: Infinity }],
      ['PATCH', 'plan', { ...plan, balanceAt: now.toISOString() }],
      ['PATCH', 'plan', { ...plan, confidence: 'certain' }],
      ['POST', 'schedules', { ...rent, date: '2026-02-29' }],
      ['POST', 'schedules', { ...rent, date: now.toISOString() }],
      ['POST', 'schedules', { ...rent, frequency: 'daily' }],
      ['POST', 'schedules', { ...rent, essential: 1 }],
      ['POST', 'schedules', { ...rent, name: '  x ' }],
      ['POST', 'schedules', { ...rent, category: ' ' }],
      ['POST', 'schedules', { ...rent, amount: 1.234 }],
      ['POST', 'shifts', { ...shift, cancelled: true }],
      ['POST', 'shifts', { ...shift, confirmed: 'true' }],
      ['POST', 'shifts', { ...shift, hours: 25 }],
      ['POST', 'shifts', { ...shift, hourlyRate: '30' }],
      ['POST', 'shifts', { ...shift, hourlyRate: 0.01, hours: 0.01 }],
      ['POST', 'shifts', { ...shift, multiplier: 11 }],
      ['DELETE', 'plan'], ['POST', 'plan', plan], ['PATCH', 'shifts', shift],
      ['POST', 'schedules', null], ['POST', 'other', rent],
    ];
    for (const args of bad) {
      expect(() => send(...args)).toThrow();
      expect(JSON.stringify(state)).toBe(before);
    }
  });

  it('isolates records by workspace and collection and removes an unreceived shift without posting', () => {
    send('POST', 'shifts', shift);
    const id = state.shifts[0].id;
    expect(id).toBeTruthy();
    const other = { ...state, shifts: [] };
    expect(() => planning(other, 'DELETE', '/api/finance/shifts/' + id, null, now)).toThrow(/no longer exists/);
    expect(() => send('DELETE', 'schedules/' + id)).toThrow(/no longer exists/);
    expect(() => send('POST', 'shifts/' + id + '/status', { expectedDate: shift.date, cancelled: true })).toThrow();
    expect(state.shifts[0].cancelled).toBe(false);
    expect(send('DELETE', 'shifts/' + id)).toEqual({ removed: true });
    expect(state.shifts).toHaveLength(0);
    expect(state.transactions).toHaveLength(0);
  });
});
