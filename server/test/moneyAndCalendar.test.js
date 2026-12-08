import { describe, expect, it } from 'vitest';
import { toCents, fromCents, sumCents } from '../lib/money.js';
import { sydneyDay, occurrenceDates } from '../services/scheduleService.js';
import { calculateSafeToSpend } from '../services/safeToSpendService.js';
import { buildFinancialState } from '../services/financialStateService.js';

const dates = (...args) => occurrenceDates(...args).map(date => date.toISOString().slice(0, 10));
describe('integer-cent money', () => {
  it('adds exact cents and rounds decimal conversion half away from zero', () => {
    expect(sumCents(['0.10', '0.20'])).toBe(30);
    expect(toCents({ toString: () => '1248.37' })).toBe(124837);
    expect(toCents('-1.005')).toBe(-101);
    expect(fromCents(30)).toBe(0.3);
    expect(() => toCents('Infinity')).toThrow();
    expect(() => toCents('9007199254740991')).toThrow();
  });
  it('never rounds a daily allowance upward or collapses independent manual bills', () => {
    const result = calculateSafeToSpend({ currentBalance: '10.31', safetyBuffer: '0.10', daysUntilPayday: 3,
      obligations: ['one', 'two'].map(protectedCostId => ({ protectedCostId, merchant: 'Room rent', amount: '0.10', kind: 'FIXED', dueDate: '2026-10-09' })) });
    expect(result.safeToSpendCents).toBe(1001);
    expect(result.dailySafeToSpendCents).toBe(333);
    expect(result.protectedMoneyCents).toBe(30);
  });
});
describe('Sydney calendar and recurring cycles', () => {
  it.each([
    ['2026-10-03T13:59:59Z', '2026-10-03'], ['2026-10-03T14:00:00Z', '2026-10-04'],
    ['2026-10-04T12:59:59Z', '2026-10-04'], ['2026-10-04T13:00:00Z', '2026-10-05'],
    ['2026-04-04T12:59:59Z', '2026-04-04'], ['2026-04-04T13:00:00Z', '2026-04-05'],
    ['2026-04-05T14:00:00Z', '2026-04-06'],
  ])('maps instant %s to local date %s', (instant, expected) => {
    expect(sydneyDay(instant).toISOString().slice(0, 10)).toBe(expected);
  });
  it('retains weekly and fortnightly anchors across separate pay cycles', () => {
    expect(dates('2026-09-18', 'WEEKLY', '2026-10-01', '2026-10-08')).toEqual(['2026-10-02']);
    expect(dates('2026-09-18', 'WEEKLY', '2026-10-09', '2026-10-16')).toEqual(['2026-10-09', '2026-10-16']);
    expect(dates('2026-09-18', 'FORTNIGHTLY', '2026-10-03', '2026-10-30')).toEqual(['2026-10-16', '2026-10-30']);
    expect(dates('2026-01-31', 'MONTHLY', '2026-02-01', '2026-02-28')).toEqual(['2026-02-28']);
    expect(dates('2026-01-31', 'MONTHLY', '2026-03-01', '2026-03-31')).toEqual(['2026-03-31']);
  });
  it('exposes exclusions, protects bills on payday and refuses an expired Sydney payday', () => {
    const cost = { id: 'rent', name: 'Rent', amount: '278.65', enabled: true, classification: 'FIXED', frequency: 'WEEKLY', nextDueDate: '2026-10-01' };
    const input = { user: { currentBalance: '684.37', expectedIncome: 99999, nextPayday: '2026-10-15', paydayConfirmed: true, safetyBuffer: '87.29' },
      protectedCosts: [cost, { ...cost, id: 'paused', enabled: false }, { ...cost, id: 'later', frequency: 'ONE_TIME', nextDueDate: '2026-10-16' }],
      now: new Date('2026-10-07T13:00:00Z') };
    const state = buildFinancialState(input);
    expect(state.window.from).toBe('2026-10-08');
    expect(state.safeToSpendCents).toBe(3978);
    expect(state.upcomingObligations.map(item => item.dueDate)).toEqual(['2026-10-08', '2026-10-15']);
    expect(state.excludedObligations.map(item => item.reason)).toEqual(['Paused by you', 'No occurrence in this payday window']);
    expect(buildFinancialState({ ...input, now: new Date('2026-10-15T13:00:00Z') }).mode).toBe('SETUP');
    expect(buildFinancialState({ ...input, user: { ...input.user, currentBalance: '10.01' } }).safeToSpendCents).toBe(-63458);
  });
});
