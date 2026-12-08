import { describe, expect, it } from 'vitest';
import { balanceFreshness, checkinChanges, nextScheduledPayday } from '../services/paydayCycleService.js';
import { forecastPayday } from '../services/holidayService.js';
import { calculateSafeToSpend } from '../services/safeToSpendService.js';
import { fromCents } from '../lib/money.js';
import { onboardingSchema, paydaySuggestionSchema } from '../validation/schemas.js';

describe('payday lifecycle and calendar boundaries', () => {
  it('leaves legacy balance age unknown instead of inventing a recent update', () => {
    expect(balanceFreshness(null)).toEqual({ updatedAt: null, ageDays: null, stale: true });
  });
  it('counts Sydney calendar days across DST, not elapsed 24-hour periods', () => {
    expect(balanceFreshness('2026-10-02T14:30:00Z', new Date('2026-10-05T13:05:00Z'))).toMatchObject({ ageDays: 3, stale: true });
    expect(balanceFreshness('2026-10-05T13:00:00Z', new Date('2026-10-05T13:05:00Z'))).toMatchObject({ ageDays: 0, stale: false });
  });
  it('suggests anchored month-end pay without overflowing February', () => {
    expect(nextScheduledPayday('2026-01-31', 'MONTHLY', new Date('2026-02-01T00:00:00Z')).toISOString().slice(0, 10)).toBe('2026-02-28');
  });
  it('recognises a weekend and crosses a year-end holiday before suggesting a business day', () => {
    expect(forecastPayday('2026-10-10', [], null).requiresConfirmation).toBe(true);
    expect(forecastPayday('2027-01-02', [{ date: '2027-01-01', name: 'New Year' }], 'PREVIOUS_BUSINESS_DAY').forecastDate.toISOString().slice(0, 10)).toBe('2026-12-31');
  });
  it('saves the reconciled balance exactly and lowers variable estimates only', () => {
    const user = { nextPayday: '2026-10-09', lastPayday: '2026-10-02', expectedIncome: 784.65, incomeVaries: true };
    const input = { actualIncome: 612.37, currentBalance: 903.28, receivedDate: new Date('2026-10-09'), nextPayday: new Date('2026-10-16') };
    expect(checkinChanges(user, input)).toMatchObject({ currentBalance: 903.28, expectedIncome: 612.37, lastActualIncome: 612.37 });
    expect(checkinChanges(user, { ...input, actualIncome: 900.19 }).expectedIncome).toBe(784.65);
    expect(checkinChanges({ ...user, incomeVaries: false }, input).expectedIncome).toBe(784.65);
    expect(checkinChanges(user, { ...input, actualIncome: 0 }).expectedIncome).toBe(0);
  });
  it('rejects a duplicate receipt, a premature cycle and an unadvanced payday', () => {
    const user = { nextPayday: '2026-10-09', lastPayday: '2026-10-02', expectedIncome: 700 };
    const input = { actualIncome: 600, currentBalance: 800, receivedDate: new Date('2026-10-09'), nextPayday: new Date('2026-10-16') };
    expect(() => checkinChanges(user, { ...input, receivedDate: new Date('2026-10-02') })).toThrow(/new pay receipt/);
    expect(() => checkinChanges(user, { ...input, nextPayday: new Date('2026-10-09') })).toThrow(/after the previous/);
  });
  it('rejects rolled-over calendar dates and unconfirmed onboarding', () => {
    expect(paydaySuggestionSchema.safeParse({ lastPayday: '2026-02-30', incomeFrequency: 'MONTHLY' }).success).toBe(false);
    expect(onboardingSchema.safeParse({ paydayConfirmed: false }).success).toBe(false);
  });
});

describe('deterministic generated money invariants (1,000 cases)', () => {
  it('conserves cents, never increases allowance when a bill grows, and rounds daily allowance down', () => {
    let seed = 20481;
    const next = max => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
    for (let index = 0; index < 1000; index++) {
      const balance = next(10000000) - 1000000; const bill = next(1000000); const buffer = next(100000); const days = 1 + next(366);
      const input = { currentBalance: fromCents(balance), safetyBuffer: fromCents(buffer), daysUntilPayday: days,
        obligations: [{ description: 'Test bill', kind: 'FIXED', amount: fromCents(bill), dueDate: '2026-10-09' }] };
      const result = calculateSafeToSpend(input);
      expect(result.safeToSpendCents).toBe(balance - bill - buffer);
      expect(result.dailySafeToSpendCents).toBe(Math.floor(Math.max(0, balance - bill - buffer) / days));
      expect(calculateSafeToSpend({ ...input, safetyBuffer: fromCents(buffer + 1) }).safeToSpendCents).toBe(result.safeToSpendCents - 1);
      expect(calculateSafeToSpend({ ...input, obligations: [{ ...input.obligations[0], amount: fromCents(bill + 1) }] }).safeToSpendCents).toBe(result.safeToSpendCents - 1);
      expect(calculateSafeToSpend({ ...input, obligations: [...input.obligations, ...input.obligations] }).safeToSpendCents).toBe(result.safeToSpendCents);
    }
  });
});
