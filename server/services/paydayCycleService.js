import { AppError } from '../lib/errors.js';
import { fromCents, toCents } from '../lib/money.js';
import { day, sydneyDay, occurrenceDates } from './scheduleService.js';

export function nextScheduledPayday(lastPayday, frequency, now = new Date()) {
  const start = new Date(Math.max(sydneyDay(now).getTime(), day(lastPayday).getTime() + 86400000));
  return occurrenceDates(lastPayday, frequency, start, new Date(start.getTime() + 366 * 86400000))[0];
}

export function balanceFreshness(updatedAt, now = new Date()) {
  const instant = updatedAt ? new Date(updatedAt) : null;
  const ageDays = instant && !Number.isNaN(instant.getTime())
    ? Math.max(0, Math.floor((sydneyDay(now) - sydneyDay(instant)) / 86400000)) : null;
  return { updatedAt: ageDays === null ? null : instant.toISOString(), ageDays, stale: ageDays === null || ageDays >= 3 };
}

export function checkinChanges(user, input, now = new Date()) {
  const previous = day(user.nextPayday);
  if (!previous || input.receivedDate < new Date(previous.getTime() - 3 * 86400000)
      || (user.lastPayday && input.receivedDate <= day(user.lastPayday))) {
    throw new AppError(409, 'CHECKIN_NOT_DUE', 'Confirm a new pay receipt near or after the current payday. For other balance changes, use Payday Setup.');
  }
  if (day(input.nextPayday) <= previous) throw new AppError(400, 'CYCLE_NOT_ADVANCED', 'The new payday must be after the previous payday.');
  const expected = user.incomeVaries
    ? fromCents(Math.min(toCents(user.expectedIncome ?? input.actualIncome), toCents(input.actualIncome)))
    : user.expectedIncome;
  return {
    // The entered balance already includes received pay. Never add actualIncome here.
    currentBalance: input.currentBalance, balanceUpdatedAt: now,
    lastPayday: input.receivedDate, lastActualIncome: input.actualIncome,
    nextPayday: day(input.nextPayday), paydayConfirmed: true, expectedIncome: expected,
  };
}
