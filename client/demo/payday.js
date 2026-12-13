import { addDays, localDate } from '../../server/services/calendar.js';
import { buildForecast } from '../../server/services/forecast.js';
import { projectRunway } from '../../server/services/runway.js';
import { estimatePace } from '../../server/services/pace.js';
import { sampleHistory } from './sampleHistory.js';

export const DEFAULT_PLAN = Object.freeze({
  balance: 540, rent: 360, bill: 80, optional: 40, paused: false,
  hours: 6, rate: 30, cancelled: false, shiftDay: 2, payday: 5, daily: 30, purchase: 0,
});
export function demoEstimate(now = new Date()) {
  const today = localDate(now, 'Australia/Sydney');
  return estimatePace(sampleHistory(today), { today });
}
export function simulatePlan(plan, now = new Date()) {
  const today = localDate(now, 'Australia/Sydney');
  const expense = (id, name, amount, offset, essential) => ({
    id, name, type: 'expense', frequency: 'one-time', date: addDays(today, offset), amount, essential,
  });
  const insights = buildForecast([], {
    now, plan: {
      balance: plan.balance, balanceAt: now, nextPayday: addDays(today, plan.payday),
      payAmount: 0, frequency: 'fortnightly', confidence: 'uncertain',
    },
    shifts: [{
      id: 'shift', name: 'Café shift', date: addDays(today, plan.shiftDay), hours: plan.hours,
      hourlyRate: plan.rate, multiplier: 1, confirmed: true, cancelled: plan.cancelled,
    }],
    schedules: [
      expense('rent', 'Rent', plan.rent, 3, true),
      expense('utilities', 'Utilities', plan.bill, 4, true),
      expense('subscription', 'Subscription', plan.optional, 2, false),
    ].filter(row => row.amount > 0),
  });
  return projectRunway(insights, { daily: plan.daily, purchase: plan.purchase, pauseOptional: plan.paused });
}

export const LIMITS = Object.freeze({
  balance: 100000, rent: 100000, optional: 100000, bill: 100000, daily: 10000,
  purchase: 100000, hours: 24, rate: 1000, shiftDay: 14, payday: 14,
});
