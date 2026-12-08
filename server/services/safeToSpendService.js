import { fromCents, toCents } from '../lib/money.js';
const amount = (value) => Math.max(0, toCents(value));

export function calculateSafeToSpend(input) {
  const currentBalance = toCents(input.currentBalance);
  const confirmedIncome = amount(input.confirmedIncomeBeforePayday);
  const protectedEssentials = deduplicateObligations((input.obligations || []).filter((item) => ['FIXED', 'ESSENTIAL', 'ADJUSTABLE_ESSENTIAL'].includes(item.kind)));
  const protectedMoney = protectedEssentials.reduce((sum, item) => sum + amount(item.convertedAmount ?? item.amount), 0) + amount(input.safetyBuffer);
  const availableMoney = currentBalance + confirmedIncome;
  const rawSafeToSpend = availableMoney - protectedMoney;
  const daysUntilPayday = Math.max(0, Number(input.daysUntilPayday || 0));
  const safeToSpend = Math.max(0, rawSafeToSpend);
  const recoveryGap = Math.max(0, -rawSafeToSpend);
  return {
    availableMoney: fromCents(availableMoney),
    protectedMoney: fromCents(protectedMoney),
    safeToSpend: fromCents(safeToSpend),
    rawSafeToSpend: fromCents(rawSafeToSpend),
    recoveryGap: fromCents(recoveryGap),
    availableMoneyCents: availableMoney,
    protectedMoneyCents: protectedMoney,
    safeToSpendCents: rawSafeToSpend,
    dailySafeToSpendCents: daysUntilPayday > 0 ? Math.floor(safeToSpend / daysUntilPayday) : null,
    dailySafeToSpend: daysUntilPayday > 0 ? fromCents(Math.floor(safeToSpend / daysUntilPayday)) : null,
    daysUntilPayday,
    mode: recoveryGap > 0 ? 'RECOVERY' : 'NORMAL',
    obligations: protectedEssentials,
  };
}

export function deduplicateObligations(obligations) {
  const selected = new Map();
  for (const item of obligations) {
    const key = item.linkedTransactionId
      ? `transaction:${item.linkedTransactionId}`
      : item.protectedCostId ? `cost:${item.protectedCostId}:${dateKey(item.dueDate)}`
      : `${normalize(item.merchant || item.description)}:${toCents(item.convertedAmount ?? item.amount)}:${dateKey(item.dueDate)}`;
    const existing = selected.get(key);
    if (!existing || (item.confirmed && !existing.confirmed)) selected.set(key, item);
  }
  return [...selected.values()];
}

export function calculateConfidence(input) {
  const checks = [
    { ok: Boolean(input.transactionsCurrent), label: 'Transactions updated recently' },
    { ok: Boolean(input.paydayConfirmed), label: 'Payday confirmed' },
    { ok: Number(input.confirmedEssentials || 0) > 0, label: 'Protected essentials confirmed' },
    { ok: Number(input.unconfirmedObligations || 0) === 0, label: 'Upcoming payments reviewed' },
    { ok: Number(input.uncategorisedTransactions || 0) === 0, label: 'Transactions categorised' },
  ];
  const score = checks.filter((item) => item.ok).length / checks.length;
  return { level: score >= 0.8 ? 'HIGH' : score >= 0.5 ? 'MEDIUM' : 'LOW', score, checks };
}

function normalize(value) { return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function dateKey(value) {
  if (!value) return 'undated';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value).toLowerCase() : parsed.toISOString().slice(0, 10);
}
