import { Router } from 'express';
import { z } from 'zod';
import { AppError, asyncHandler } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { idParamsSchema } from '../validation/schemas.js';
import { asDay, daysBetween, localDate, occurrence } from '../services/calendar.js';
import { shiftEarnings } from '../services/forecast.js';
import { withBankLock } from '../services/bankLock.js';

export const planningRoutes = Router();
const date = z.iso.date();
const precise = z.number().finite().multipleOf(0.01);
const amount = precise.min(0.01).max(100000000);
const name = z.string().trim().min(2).max(100);
const cadence = z.enum(['weekly', 'fortnightly', 'monthly']);
const plan = z.strictObject({
  balance: precise.min(-100000000).max(100000000), nextPayday: date,
  payAmount: precise.min(0).max(100000000), frequency: cadence,
  confidence: z.enum(['confirmed', 'expected', 'uncertain']),
});
const schedule = z.strictObject({
  name, amount, date, type: z.enum(['income', 'expense']), category: z.string().trim().min(1).max(80),
  confirmed: z.boolean(), essential: z.boolean(), frequency: cadence.or(z.literal('one-time')),
});
const shift = z.strictObject({
  name, date, confirmed: z.boolean(), hours: precise.min(0.01).max(24),
  hourlyRate: precise.min(0.01).max(100000), multiplier: precise.min(0.01).max(10),
}).refine((entry) => shiftEarnings(entry) > 0, 'Enter a shift worth at least one cent.');

const conflict = () => new AppError(409, 'PLAN_CHANGED', 'This item changed. Refresh the page and check the next payment.');
const missing = () => new AppError(404, 'ITEM_NOT_FOUND', 'This planned item no longer exists.');
const cancelledShift = () => new AppError(409, 'SHIFT_CANCELLED', 'Restore this shift before editing it or recording a payment.');
const dateValue = (day) => new Date(day + 'T00:00:00.000Z');
const anchor = (day, original, frequency) =>
  original?.frequency === frequency && asDay(original.date || original.nextPayday) === day && original.anchorDay
    ? original.anchorDay : Number(day.slice(-2));

// Serialize changes with demo and bank sync, including the lookup that chooses the active balance.
function write(handler) {
  return asyncHandler(async (req, res) => {
    const userId = req.user.id;
    const today = localDate(new Date(), req.user.preferences.timezone);
    const day = req.body?.date || req.body?.nextPayday;
    if (day && (Math.abs(daysBetween(today, day)) > 366 || (req.body.nextPayday && day < today))) {
      throw new AppError(400, 'DATE_OUT_OF_RANGE', 'Choose a date within one year. Your next payday must be today or later.');
    }
    const value = await withBankLock(userId, async (tx) => {
      const demo = await tx.transaction.findFirst({ where: { userId, source: 'demo_balance' }, select: { id: true } });
      if (demo) throw new AppError(409, 'DEMO_ACTIVE', 'Disconnect the demo before editing your personal plan.');
      const bank = await tx.bankLink.findUnique({ where: { userId } });
      const linked = bank?.accountId && bank.syncedAt && bank.balance !== null;
      return handler({ tx, userId, today, bank: linked ? bank : null, id: req.params.id, body: req.body });
    });
    res.json(value);
  });
}

planningRoutes.patch('/plan', validate(plan), write(async ({ tx, userId, body, bank }) => {
  const existing = await tx.plan.findUnique({ where: { userId } });
  const data = {
    ...body,
    // Preserve the independent manual snapshot, never copy provider data to a plan.
    balance: bank ? existing?.balance ?? null : body.balance,
    balanceAt: bank ? existing?.balanceAt ?? null : new Date(),
    anchorDay: anchor(body.nextPayday, existing, body.frequency), nextPayday: dateValue(body.nextPayday),
  };
  await tx.plan.upsert({ where: { userId }, create: { ...data, userId }, update: data });
  return { saved: true };
}));

// Set a specific state so retries never undo a cancellation. Keep the original pay and confirmation.
planningRoutes.patch('/shifts/:id/status', validate(idParamsSchema, 'params'),
  validate(z.strictObject({ expectedDate: date, cancelled: z.boolean() })),
  write(async ({ tx, userId, id, body }) => {
    const where = { id, userId };
    const row = await tx.shift.findFirst({ where });
    if (!row) throw missing();
    if (asDay(row.date) !== body.expectedDate) throw conflict();
    if (row.cancelled !== body.cancelled) {
      await tx.shift.update({ where, data: { cancelled: body.cancelled } });
    }
    return { cancelled: body.cancelled };
  }));

for (const [kind, schema] of [['schedule', schedule], ['shift', shift]]) {
  const collection = '/' + kind + 's';
  const item = collection + '/:id';
  const id = validate(idParamsSchema, 'params');
  const save = write(async ({ tx, userId, id, body }) => {
    const previous = id ? await tx[kind].findFirst({ where: { id, userId } }) : null;
    if (id && !previous) throw missing();
    if (kind === 'shift' && previous?.cancelled) throw cancelledShift();
    const data = { ...body, date: dateValue(body.date) };
    if (kind === 'schedule') data.anchorDay = anchor(body.date, previous, body.frequency);
    if (id) await tx[kind].update({ where: { id, userId }, data });
    else await tx[kind].create({ data: { ...data, userId } });
    return { saved: true };
  });
  planningRoutes.post(collection, validate(schema), save);
  planningRoutes.patch(item, id, validate(schema), save);
  planningRoutes.delete(item, id, write(async ({ tx, userId, id }) => {
    const deleted = await tx[kind].deleteMany({ where: { userId, id } });
    if (!deleted.count) throw missing();
    return { removed: true };
  }));
}

// The client sends the date it saw. Retrying a payment must not settle the next occurrence.
for (const kind of ['plan', 'schedule', 'shift']) {
  const main = kind === 'plan';
  const path = main ? '/plan/settle' : '/' + kind + 's/:id/settle';
  const params = main ? [] : [validate(idParamsSchema, 'params')];
  planningRoutes.post(path, ...params, validate(z.strictObject({ expectedDate: date })), write(async ({ tx, userId, id, today, bank, body }) => {
    const where = main ? { userId } : { userId, id };
    const row = await tx[kind].findFirst({ where });
    if (!row) throw missing();
    if (kind === 'shift' && row.cancelled) throw cancelledShift();
    const due = asDay(main ? row.nextPayday : row.date);
    if (due !== body.expectedDate) throw conflict();
    if (main && due > today) throw new AppError(400, 'PAYDAY_NOT_DUE', 'Wait for your payday before recording this deposit.');
    const value = kind === 'shift' ? shiftEarnings(row) : Number(main ? row.payAmount : row.amount);
    if (!(value > 0)) throw new AppError(400, 'MISSING_AMOUNT', 'Enter a payment amount first.');
    if (!bank) {
      await tx.transaction.create({ data: {
        userId, amount: value, merchant: row.name || 'Payday', source: 'manual',
        type: row.type === 'expense' ? 'EXPENSE' : 'INCOME',
        category: row.type === 'expense' ? row.category : 'Income', occurredAt: new Date(),
      } });
    }
    const next = occurrence(due, row.frequency, 1, row.anchorDay ?? Number(due.slice(-2)));
    if (next) {
      const data = main ? { nextPayday: dateValue(next) } : { date: dateValue(next), anchorDay: row.anchorDay ?? Number(due.slice(-2)) };
      await tx[kind].update({ where, data });
    } else await tx[kind].delete({ where });
    return { settled: true, next, recorded: !bank };
  }));
}
