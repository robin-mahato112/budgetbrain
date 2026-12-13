import { Router } from 'express';
import { AppError, asyncHandler } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { idParamsSchema } from '../validation/schemas.js';
import { withBankLock } from '../services/bankLock.js';
import { ensurePersonalTargets, ensureUniqueLimit, publicTarget, targetMonth, validateTarget } from '../services/targets.js';

export const targetRoutes = Router();

for (const [kind, model] of Object.entries({ budgets: 'budget', goals: 'savingsGoal', debts: 'debt' })) {
  const path = '/' + kind;
  const checkId = validate(idParamsSchema, 'params');
  const handle = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const userId = req.user.id;
    const month = targetMonth(req.user.preferences.timezone);
    const where = kind === 'budgets' ? { userId, month: new Date(month) } : { userId };
    const result = await withBankLock(userId, async (tx) => {
      const demo = await tx.transaction.findFirst({ where: { userId, source: 'demo_balance' }, select: { id: true } });
      ensurePersonalTargets(demo);
      const store = tx[model];
      if (req.method === 'GET') return (await store.findMany({ where, orderBy: { createdAt: 'asc' } })).map(publicTarget);
      if (id && !await store.findFirst({ where: { ...where, id }, select: { id: true } })) {
        throw new AppError(404, 'TARGET_NOT_FOUND', 'This item was removed or is no longer current.');
      }
      if (req.method === 'DELETE') {
        await store.delete({ where: { ...where, id } });
        return { deleted: true };
      }
      const data = validateTarget(kind, req.body, month, Boolean(id));
      if (data.category) {
        const limits = await store.findMany({ where, select: { id: true, category: true } });
        ensureUniqueLimit(limits, data.category, id);
      }
      if (data.month) data.month = new Date(data.month);
      if (data.deadline) data.deadline = new Date(data.deadline);
      const row = id
        ? await store.update({ where: { ...where, id }, data })
        : await store.create({ data: { ...data, userId } });
      return publicTarget(row);
    });
    res.status(req.method === 'POST' ? 201 : 200).json(result);
  });
  targetRoutes.get(path, handle);
  targetRoutes.post(path, handle);
  targetRoutes.patch(path + '/:id', checkId, handle);
  targetRoutes.delete(path + '/:id', checkId, handle);
}
