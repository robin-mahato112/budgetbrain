import { fromCents, toCents } from '../lib/money.js';
import { AppError } from '../lib/errors.js';
import { moneyPressure } from './moneyPressureService.js';
import { sydneyDay } from './scheduleService.js';
import { createHash } from 'node:crypto';
// Purchase decisions use the same persisted state as the dashboard.
export function assessPurchase(state, amount, selectedDate) {
  if (!state.readiness?.ready) return { ok: true, affordable: false, mode: 'Setup Needed', remainingGuiltFree: 0, recoveryGap: 0, message: 'Complete payday setup and review your essentials before checking a purchase.' };
  const today = state.window?.from ?? sydneyDay().toISOString().slice(0, 10);
  const date = selectedDate || today;
  if (date < today || (selectedDate && date > state.nextPayday)) {
    throw new AppError(400, 'PURCHASE_DATE_OUTSIDE_CYCLE', 'Choose a purchase date from today through your confirmed payday.');
  }
  const elapsedDays = (Date.parse(date) - Date.parse(today)) / 86400000;
  const daysAfterPurchase = Math.max(0, (state.daysUntilPayday ?? 0) - elapsedDays);
  const amountCents = toCents(amount);
  const beforeCents = state.safeToSpendCents ?? toCents(state.safeToSpend);
  const remainingCents = beforeCents - amountCents;
  const remaining = fromCents(remainingCents);
  const dailyAfterCents = daysAfterPurchase > 0 ? Math.floor(Math.max(0, remainingCents) / daysAfterPurchase) : null;
  const pressure = moneyPressure({
    safeToSpend: remaining,
    availableBalance: fromCents(toCents(state.availableBalance) - amountCents),
    daysUntilPayday: daysAfterPurchase,
    protectedAmount: state.protectedAmount,
    safetyBuffer: state.safetyBuffer,
  });
  const verdict = remainingCents < 0 ? 'OVER' : pressure.level === 'LOW' ? 'FINE' : 'TIGHT';
  // Include cost and buffer totals: individual bill edits need not change User.updatedAt.
  const previewRevision = createHash('sha256').update(JSON.stringify([
    today, state.nextPayday, state.planRevision, state.currency, state.balanceSource,
    state.availableBalanceCents, state.safetyBufferCents, beforeCents,
  ])).digest('hex');
  const mode = state.mode === 'RECOVERY' ? 'Recovery Mode' : state.moneyPressure === 'HIGH' ? 'Watch Mode' : 'Freedom Mode';
  const format = (value) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: state.currency || 'AUD' }).format(value);
  return {
    ok: true, affordable: remaining >= 0, mode,
    date, daysAfterPurchase, dailyAfterCents, verdict, previewRevision,
    canLog: date === today, canAdjustBalance: state.balanceSource === 'MANUAL',
    remainingGuiltFree: Math.max(0, remaining), recoveryGap: Math.max(0, -remaining),
    safeToSpendBefore: state.safeToSpend, safeToSpendAfter: remaining, safeToSpendAfterCents: remainingCents, currency: state.currency,
    message: {
      FINE: 'Fine. Your planned bills and buffer remain covered.',
      TIGHT: 'Tight. The purchase fits, but leaves little room in this cycle.',
      OVER: `Over by ${format(Math.max(0, -remaining))}. Your remaining balance would fall short of protected costs.`,
    }[verdict],
  };
}
