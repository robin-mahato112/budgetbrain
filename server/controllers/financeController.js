import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { evaluatePurchase } from '../services/financialContextService.js';
import { loadInsights } from '../services/insights.js';

export async function getFinanceSummary(req, res) {
  const { monthlyIncome, monthlyExpenses, currentSavings, totalDebt } = await loadInsights(req.user);
  res.json({ income: monthlyIncome, expenses: monthlyExpenses, savings: currentSavings, debt: totalDebt });
}

export async function getTransactionInsights(req, res) {
  res.json(await loadInsights(req.user));
}

const amount = z.number().positive().max(100000000).multipleOf(0.01);
const purchase = z.strictObject({
  amount: z.union([amount, z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).transform(Number).pipe(amount)]),
  category: z.string().trim().max(80).optional(),
  description: z.string().trim().max(500).optional(),
});

export const explanationRequest = z.strictObject({
  amount, revision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

// Recompute on both requests. The revision catches plan changes in another tab
// before charging a request or explaining a result the user no longer sees.
export async function reviewPurchase(user, input) {
  const insights = await loadInsights(user);
  const mode = insights.moneyMode;
  const result = evaluatePurchase(insights, input);
  const facts = {
    currency: mode.currency, purchase: input.amount, daysUntilPayday: mode.daysUntilPayday,
    balance: mode.currentBalance, protectedEssentials: mode.protectedMoney,
    confirmedIncomeBeforePayday: mode.confirmedIncome, timingBuffer: mode.timingBuffer,
    safeToSpendBefore: mode.guiltFreeSpending, shortfallBefore: mode.recoveryGap,
    affordable: result.affordable, safeToSpendAfter: result.remainingGuiltFree,
    shortfallAfter: result.recoveryGap,
  };
  const revision = createHash('sha256').update(JSON.stringify([facts, result.horizons])).digest('hex');
  return { result, facts, revision };
}

export async function checkAffordability(req, res) {
  const parsed = purchase.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, 'INVALID_PURCHASE', 'Check the purchase details and enter a positive amount with up to two decimals.');
  const { result, facts, revision } = await reviewPurchase(req.user, parsed.data);
  res.json({ ...result, revision, safeToSpendBefore: facts.safeToSpendBefore, shortfallBefore: facts.shortfallBefore });
}
