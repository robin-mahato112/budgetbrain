import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { fromCents, toCents } from '../lib/money.js';
import { prisma } from '../lib/prisma.js';
import { getFinancialState } from '../services/financialStateService.js';
import { assessPurchase } from '../services/purchaseAssessmentService.js';
import { cleanCategory } from '../services/transactionImportService.js';
import { sydneyDay } from '../services/scheduleService.js';

const amount = z.union([z.number(), z.string().trim()])
  .refine(value => /^\d+(\.\d{1,2})?$/.test(String(value)) && Number(value) > 0 && Number(value) <= 100000000, 'Enter a positive amount in dollars and cents.')
  .transform(Number);
export const purchasePreviewSchema = z.object({
  amount,
  category: z.string().trim().max(80).optional(),
  description: z.string().trim().max(120).optional(),
  date: z.iso.date().optional(),
}).strict();
export const purchaseLogSchema = purchasePreviewSchema.extend({
  date: z.iso.date(),
  previewRevision: z.string().regex(/^[0-9a-f]{64}$/),
  requestId: z.string().uuid(),
  deductFromBalance: z.boolean(),
});

export async function checkAffordability(req, res) {
  const state = await getFinancialState(req.user.id);
  if (!state) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  res.json(assessPurchase(state, req.body.amount, req.body.date));
}

export async function logPurchase(req, res) {
  const input = req.body;
  const userId = req.user.id;
  const source = 'purchase_check';
  const compoundKey = { userId, source, externalId: input.requestId };
  const where = { userId_source_externalId: compoundKey };
  const fingerprint = createHash('sha256').update(JSON.stringify([
    input.amount, input.category || '', input.description || '', input.date, input.deductFromBalance, input.previewRevision,
  ])).digest('hex');
  function receipt(row, replay) {
    if (row.fingerprint !== fingerprint) throw new AppError(409, 'PURCHASE_KEY_REUSED', 'This purchase request was already used with different details.');
    return { transactionId: row.id, replay, deducted: input.deductFromBalance };
  }
  try {
    const result = await prisma.$transaction(async tx => {
      const existing = await tx.transaction.findUnique({ where });
      if (existing) return receipt(existing, true);
      const now = new Date();
      if (input.date !== sydneyDay(now).toISOString().slice(0, 10)) {
        throw new AppError(400, 'LOG_TODAY_ONLY', 'Only a purchase made today can be logged from this preview.');
      }
      const state = await getFinancialState(userId, now, tx);
      if (!state?.readiness.ready || assessPurchase(state, input.amount, input.date).previewRevision !== input.previewRevision) {
        throw new AppError(409, 'STALE_PURCHASE_PREVIEW', 'Your plan changed. Check the purchase again before logging it.');
      }
      if (input.deductFromBalance) {
        if (state.balanceSource !== 'MANUAL') throw new AppError(409, 'MANUAL_BALANCE_REQUIRED', 'Enter a manual balance before deducting this purchase.');
        const newBalance = fromCents(state.availableBalanceCents - toCents(input.amount));
        if (newBalance < -100000000) throw new AppError(400, 'BALANCE_OUT_OF_RANGE', 'The adjusted balance exceeds the supported range.');
        // Recording one expense does not establish that the whole snapshot has been reconciled.
        await tx.user.update({ where: { id: userId }, data: { currentBalance: newBalance } });
      }
      const merchant = input.description || 'Purchase';
      const transaction = await tx.transaction.create({ data: {
        ...compoundKey, fingerprint, type: 'EXPENSE', currency: state.currency, occurredAt: now,
        amount: input.amount, merchant, description: input.description || null,
        category: cleanCategory(input.category, merchant, 'expense'),
      } });
      return receipt(transaction, false);
    }, { isolationLevel: 'Serializable' });
    res.status(result.replay ? 200 : 201).json(result);
  } catch (error) {
    if (!['P2034', 'P2002'].includes(error.code)) throw error;
    const existing = await prisma.transaction.findUnique({ where });
    if (existing) return res.json(receipt(existing, true));
    throw new AppError(409, 'STALE_PURCHASE_PREVIEW', 'Your plan changed while saving. Check the purchase again.');
  }
}
