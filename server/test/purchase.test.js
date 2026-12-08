import { describe, expect, it } from 'vitest';
import { purchaseLogSchema, purchasePreviewSchema } from '../controllers/purchaseController.js';
import { assessPurchase } from '../services/purchaseAssessmentService.js';

const state = {
  readiness: { ready: true }, planRevision: '2026-12-08T07:00:00.000Z',
  window: { from: '2026-12-08', through: '2026-12-15' }, nextPayday: '2026-12-15',
  daysUntilPayday: 7, currency: 'AUD', availableBalanceCents: 55000, availableBalance: 550,
  protectedAmount: 250, safetyBuffer: 50, safetyBufferCents: 5000,
  safeToSpendCents: 30000, safeToSpend: 300, balanceSource: 'MANUAL',
};

describe('purchase decisions against a manual snapshot', () => {
  it.each([
    [12.35, 'FINE', 28765, 4109],
    [299.99, 'TIGHT', 1, 0],
    [300.01, 'OVER', -1, 0],
  ])('checks a $%s purchase in whole cents', (amount, verdict, remaining, daily) => {
    expect(assessPurchase(state, amount)).toMatchObject({
      verdict, safeToSpendAfterCents: remaining, dailyAfterCents: daily, canLog: true,
    });
  });

  it('retains committed expenses through payday for future projections', () => {
    expect(assessPurchase(state, 12.35, '2026-12-10')).toMatchObject({
      canLog: false, safeToSpendAfterCents: 28765, daysAfterPurchase: 5, dailyAfterCents: 5753,
    });
    expect(assessPurchase(state, 12.35, state.nextPayday).dailyAfterCents).toBeNull();
  });

  it.each(['2026-12-07', '2026-12-16'])('rejects %s outside the confirmed cycle', date => {
    expect(() => assessPurchase(state, 1, date)).toThrow('confirmed payday');
  });

  it('invalidates a preview after a bill changes the spendable balance', () => {
    const updated = { ...state, safeToSpendCents: 26560, safeToSpend: 265.60 };
    expect(assessPurchase(updated, 12.35).previewRevision).not.toBe(assessPurchase(state, 12.35).previewRevision);
  });

  it('requires an actual calendar date, whole cents and explicit deduction preference', () => {
    expect(purchasePreviewSchema.safeParse({ amount: '0.001' }).success).toBe(false);
    expect(purchasePreviewSchema.safeParse({ amount: '1.00', date: '2026-02-30' }).success).toBe(false);
    const log = { amount: '1.00', date: state.window.from, previewRevision: assessPurchase(state, 1).previewRevision,
      requestId: '83e0240c-9eef-4a90-885f-8887c54c288c' };
    expect(purchaseLogSchema.safeParse(log).success).toBe(false);
    expect(purchaseLogSchema.safeParse({ ...log, deductFromBalance: false }).success).toBe(true);
  });
});
