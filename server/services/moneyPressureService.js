function formatMoney(value) {
  const sign = value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}

export function moneyPressure({ safeToSpend, availableBalance, daysUntilPayday, protectedAmount, safetyBuffer }) {
  const reasons = [
    `${formatMoney(safeToSpend)} safe to spend`,
    daysUntilPayday === null ? 'Payday is not set' : `${daysUntilPayday} days until payday`,
    `${formatMoney(protectedAmount)} protected before payday`,
  ];
  if (safeToSpend < 0) return { level: 'CRITICAL', reasons: [...reasons, `${formatMoney(Math.abs(safeToSpend))} projected shortfall`] };
  const ratio = availableBalance > 0 ? safeToSpend / availableBalance : 0;
  const daily = daysUntilPayday > 0 ? safeToSpend / daysUntilPayday : safeToSpend;
  if (safeToSpend === 0 || ratio < 0.05 || (daysUntilPayday >= 7 && daily < 10)) return { level: 'HIGH', reasons };
  if (ratio < 0.2 || (daysUntilPayday >= 5 && daily < 25) || safetyBuffer === 0) return { level: 'MEDIUM', reasons: safetyBuffer === 0 ? [...reasons, 'No safety buffer configured'] : reasons };
  return { level: 'LOW', reasons };
}
