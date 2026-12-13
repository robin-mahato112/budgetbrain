import { cents } from './forecast.js';

export function evaluatePurchase(insights, purchase) {
  const amount = cents(purchase.amount);
  const mode = insights.moneyMode;
  if (!Number.isSafeInteger(amount) || amount <= 0 || mode.status === 'setup') {
    return {
      ok: false, affordable: false, mode: mode.name,
      message: mode.status === 'setup' ? mode.message : 'Enter a positive purchase amount.',
      remainingGuiltFree: mode.guiltFreeSpending, recoveryGap: mode.recoveryGap, horizons: [],
    };
  }
  const remaining = cents(mode.guiltFreeSpending) - cents(mode.recoveryGap) - amount;
  const remainingGuiltFree = Math.max(0, remaining) / 100;
  const recoveryGap = Math.max(0, -remaining) / 100;
  const category = String(purchase.category || '').trim() || 'purchase';
  const display = new Intl.NumberFormat('en-AU', { style: 'currency', currency: mode.currency }).format;
  const message = mode.status === 'recovery'
    ? `This ${category} would increase your recovery gap from ${display(mode.recoveryGap)} to ${display(recoveryGap)}.`
    : remaining < 0
      ? `This purchase would leave a shortfall of ${display(recoveryGap)} before payday.`
      : mode.status === 'watch'
        ? `This is possible, but it would leave only ${display(remainingGuiltFree)} until payday.`
        : `This fits within your guilt-free spending. You would have ${display(remainingGuiltFree)} left until payday.`;
  return {
    ok: true, mode: mode.name, affordable: remaining >= 0, message, remainingGuiltFree, recoveryGap,
    horizons: insights.forecast.horizons.map((entry) => ({
      ...entry, balance: (cents(entry.balance) - amount) / 100, estimatedBalance: (cents(entry.estimatedBalance) - amount) / 100,
    })),
  };
}
