import { addDays, localDate, occurrence } from '../../../server/services/calendar.js';
import { transactionDay } from '../../../server/services/forecast.js';
import { buildMonthlyInsights } from '../../../server/services/financialContextService.js';
import { defaultPreferences } from '../../../server/services/preferences.js';
import { sampleHistory } from '../../demo/sampleHistory.js';

export function emptyBudget(name = 'My budget') {
  return {
    version: 1, user: { _id: 'private', name }, preferences: { ...defaultPreferences },
    plan: null, transactions: [], schedules: [], shifts: [], documents: [], budgets: [], debts: [], goals: [],
  };
}

// The same five-day story as the standalone simulator, in an editable ledger.
export function sampleBudget(now = new Date()) {
  const state = emptyBudget();
  const today = localDate(now, state.preferences.timezone);
  const date = offset => addDays(today, offset);
  const stamp = now.toISOString();
  const makeRow = (row, index) => ({
    ...row, id: 'sample-' + index, description: row.merchant, source: 'sample',
    occurredAt: row.occurredAt + 'T00:00:00.000Z', createdAt: stamp, updatedAt: stamp,
  });
  const expense = (name, category, amount, day, essential) => ({
    id: name, name, category, amount, date: date(day), type: 'expense', essential, confirmed: true, frequency: 'one-time',
  });
  state.user = { _id: 'sample', name: 'Sample budget' };
  state.plan = { balance: 540, balanceAt: stamp, nextPayday: date(5), payAmount: 1280, frequency: 'fortnightly', confidence: 'confirmed' };
  state.schedules = [
    expense('Rent', 'Housing', 360, 3, true), expense('Utilities', 'Bills', 80, 4, true),
    expense('Subscription', 'Subscriptions', 40, 2, false),
  ];
  state.shifts = [{ id: 'cafe', name: 'Café shift', hours: 6, hourlyRate: 30, multiplier: 1, date: date(2), confirmed: true, cancelled: false }];
  state.transactions = [
    ...sampleHistory(today),
    { merchant: 'Harbour Café payroll', amount: 1280, type: 'INCOME', category: 'Income', occurredAt: date(-9) },
    { merchant: 'Fresh market', amount: 74.50, type: 'EXPENSE', category: 'Groceries', occurredAt: date(-2) },
    { merchant: 'Train top-up', amount: 25, type: 'EXPENSE', category: 'Transport', occurredAt: date(-1) },
    { merchant: 'Emergency fund', amount: 60, type: 'SAVING', category: 'Savings', occurredAt: today },
  ].map(makeRow);
  state.budgets = [{ id: 'food', category: 'Groceries', limit: 320, month: today.slice(0, 7) + '-01' }];
  state.goals = [{ id: 'buffer', name: 'Emergency fund', target: 1000, current: 460, monthly: 120, deadline: date(180) }];
  return state;
}

export function insightsFor(state, now = new Date()) {
  const { preferences, transactions } = state;
  const today = localDate(now, preferences.timezone);
  const month = today.slice(0, 7) + '-01';
  const previous = occurrence(month, 'monthly', -1);
  const demo = transactions.find(row => row.source === 'demo_balance');
  const plan = demo ? null : state.plan;
  const schedules = demo ? [] : state.schedules;
  const shifts = demo ? [] : state.shifts;
  const history = demo ? transactions.filter(row => row.source === 'demo_bank' || row === demo || row.createdAt > demo.createdAt) : transactions;
  const current = [], previousTransactions = [];
  for (const item of history) {
    if (item.source === 'demo_balance') continue;
    const day = transactionDay(item, preferences.timezone);
    if (day > today) continue;
    if (day >= month) current.push(item);
    else if (day >= previous) previousTransactions.push(item);
  }
  const debts = demo ? [] : state.debts;
  const goals = demo ? [] : state.goals;
  const budgets = demo ? [] : state.budgets.filter(b => b.month === month);
  const result = buildMonthlyInsights(current, { preferences, history, previousTransactions, plan, schedules, shifts, debts, goals, now });
  return { ...result, plan, schedules, shifts, preferences, debts, goals, budgets, linkedBalance: null, linkedAt: null };
}
