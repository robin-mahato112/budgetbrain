import { cleanCategory } from '../transactionImportService.js';
import { sydneyDay } from '../scheduleService.js';

// Fictional, deliberately uneven examples. Never an account balance reconciliation.
const scenarios = {
  freedom: { label: 'Steady fortnight, irregular utility bill', balance: 1248.37, paydayDays: 9,
    income: { merchant: 'HARBOUR HOSPITALITY PAY', amount: 1684.73, frequency: 'fortnightly' },
    rows: [['HARBOUR HOSPITALITY PAY', 1684.73, 'INCOME', 5], ['RENT REF 2841', 557.30, 'EXPENSE', 4],
      ['WOOLWORTHS 1198 NEWTOWN', 67.83, 'EXPENSE', 3], ['OPAL TOP UP', 23.40, 'EXPENSE', 2],
      ['AGL ENERGY ADJUSTMENT', 143.76, 'EXPENSE', 1], ['SQ *CORNER CAFE', 6.80, 'EXPENSE', 0]] },
  watch: { label: 'Reduced shifts, rent approaching', balance: 486.19, paydayDays: 8,
    income: { merchant: 'CASUAL PAY WK41', amount: 784.65, frequency: 'weekly' },
    rows: [['CASUAL PAY WK40', 923.18, 'INCOME', 12], ['CASUAL PAY WK41', 784.65, 'INCOME', 5],
      ['RENT REF 2841', 278.65, 'EXPENSE', 4], ['ALDI MARRICKVILLE', 58.27, 'EXPENSE', 3],
      ['UBER TRIP HELP.UBER', 18.93, 'EXPENSE', 2], ['AMAYSIM MOBILE', 29.90, 'EXPENSE', 1],
      ['KMART REFUND', 14.75, 'INCOME', 0]] },
  recovery: { label: 'Late payroll and an unexpected repair', balance: -73.42, paydayDays: 10,
    income: { merchant: 'PAYROLL DELAYED', amount: 1136.82, frequency: 'fortnightly' },
    rows: [['PAYROLL PRIOR CYCLE', 1136.82, 'INCOME', 18], ['RENT REF 2841', 557.30, 'EXPENSE', 11],
      ['TYREPOWER REPAIR', 286.45, 'EXPENSE', 6], ['CHEMIST WAREHOUSE', 24.89, 'EXPENSE', 3],
      ['COLES 0876', 43.17, 'EXPENSE', 2], ['OVERDRAWN FEE', 5.00, 'EXPENSE', 1]] },
  student: { label: 'Student: mixed shifts and study costs', balance: 318.76, paydayDays: 6,
    income: { merchant: 'CAMPUS CAFE PAY', amount: 642.83, frequency: 'weekly' },
    rows: [['CAMPUS CAFE PAY', 642.83, 'INCOME', 3], ['TUTORING TRANSFER', 76.50, 'INCOME', 8],
      ['ROOM RENT REF 83', 247.50, 'EXPENSE', 2], ['OFFICEWORKS PRINT', 13.64, 'EXPENSE', 1],
      ['OPAL TOP UP', 18.70, 'EXPENSE', 1], ['ALDI STORES', 46.81, 'EXPENSE', 0]] },
  renter: { label: 'Renter: quarterly water and monthly internet', balance: 892.46, paydayDays: 12,
    income: { merchant: 'FORTNIGHTLY PAY', amount: 1846.29, frequency: 'fortnightly' },
    rows: [['FORTNIGHTLY PAY', 1846.29, 'INCOME', 2], ['RENT UNIT 4', 673.50, 'EXPENSE', 1],
      ['SYDNEY WATER QTR', 118.43, 'EXPENSE', 8], ['AUSSIE BROADBAND', 89.00, 'EXPENSE', 4],
      ['WOOLWORTHS METRO', 72.36, 'EXPENSE', 3], ['7 ELEVEN FUEL', 61.27, 'EXPENSE', 0]] },
};
const dateAt = days => { const date = sydneyDay(); date.setUTCDate(date.getUTCDate() + days); return date; };
export function listDemoBankScenarios() {
  return Object.entries(scenarios).map(([id, item]) => ({ id, label: item.label, balance: item.balance, nextPayday: dateAt(item.paydayDays).toISOString().slice(0, 10) }));
}
export async function connectDemoBank(scenarioId = 'freedom') { return scenarioFor(scenarioId); }
export async function syncDemoAccounts(connection) { return scenarioFor(connection.scenario); }
export async function getDemoBalances(connection) {
  const scenario = scenarioFor(connection.scenario);
  return [{ id: 'demo-' + scenario.scenario + '-spend', name: 'Fictional Everyday Account', balance: scenario.balance }];
}
export async function getDemoTransactions(connection) { return scenarioFor(connection.scenario).transactions; }
export async function disconnectDemoBank() { return { disconnected: true }; }
function scenarioFor(scenarioId) {
  const id = Object.hasOwn(scenarios, scenarioId) ? scenarioId : 'freedom';
  const item = scenarios[id];
  return {
    label: item.label, balance: item.balance, income: item.income,
    nextPayday: dateAt(item.paydayDays).toISOString().slice(0, 10),
    scenario: id, provider: 'mock-bank', connectedAt: new Date(),
    disclaimer: 'Fictional sample history only. No real bank account is connected. Manually confirm your balance, payday and bills.',
    transactions: item.rows.map(([merchant, amount, type, daysAgo]) => ({
      merchant, description: merchant, amount, type,
      category: type === 'INCOME' ? 'Income' : cleanCategory('', merchant, 'expense'),
      occurredAt: dateAt(-daysAgo),
    })),
  };
}
