import { addDays, localDate } from '../../server/services/calendar.js';
import { buildForecast, cents } from '../../server/services/forecast.js';
import { evaluatePurchase } from '../../server/services/purchase.js';

export function previewPurchase(balance, rent, price, now = new Date()) {
  const today = localDate(now, 'Australia/Sydney');
  const insights = buildForecast([], {
    now, plan: {
      balance, balanceAt: now, nextPayday: addDays(today, 5),
      payAmount: 0, frequency: 'fortnightly', confidence: 'uncertain',
    },
    schedules: [{
      name: 'Rent', category: 'Housing', type: 'expense', essential: true,
      amount: rent, frequency: 'one-time', date: addDays(today, 1),
    }],
  });
  const result = evaluatePurchase(insights, { amount: price });
  const left = (cents(balance) - cents(price)) / 100;
  const outcome = rent > balance ? 'rent' : left < 0 ? 'cash'
    : result.recoveryGap > 0 ? 'short' : result.remainingGuiltFree > 0 ? 'room' : 'exact';
  return { ...result, left, outcome, safe: insights.moneyMode.guiltFreeSpending };
}
