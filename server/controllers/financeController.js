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

const purchase = z.strictObject({
  amount: z.coerce.number().positive().max(100000000).multipleOf(0.01),
  category: z.string().trim().max(80).optional(),
  description: z.string().trim().max(500).optional(),
});
export async function checkAffordability(req, res) {
  const parsed = purchase.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, 'INVALID_PURCHASE', 'Check the purchase details and enter a positive amount with up to two decimals.');
  res.json(evaluatePurchase(await loadInsights(req.user), parsed.data));
}
