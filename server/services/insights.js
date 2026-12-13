import { prisma } from '../lib/prisma.js';
import { buildMonthlyInsights } from './financialContextService.js';
import { addDays, asDay, localDate, occurrence, startOfDay } from './calendar.js';
import { transactionDay } from './forecast.js';
import { publicTarget } from './targets.js';
import { preferencesFor } from './preferences.js';

function publicPlan(row) {
  if (!row) return null;
  return {
    balance: row.balance == null ? null : Number(row.balance), balanceAt: row.balanceAt, nextPayday: asDay(row.nextPayday),
    payAmount: Number(row.payAmount), frequency: row.frequency, confidence: row.confidence,
    anchorDay: row.anchorDay,
  };
}
function publicItem({ userId, updatedAt, ...item }) {
  const fields = { ...item, date: asDay(item.date) };
  for (const key of ['amount', 'hours', 'hourlyRate', 'multiplier']) {
    if (key in item) fields[key] = Number(item[key]);
  }
  return fields;
}

// A single consistent snapshot feeds the dashboard, purchase simulator and provider summaries.
// Never cap financial totals to the ledger's page size.
export async function loadInsights(user) {
  const preferences = preferencesFor(user);
  const { timezone } = preferences;
  const where = { userId: user.id };
  const now = new Date();
  const today = localDate(now, timezone);
  const month = today.slice(0, 7) + '-01';
  const previousMonth = occurrence(month, 'monthly', -1);
  const ordered = { where, orderBy: [{ date: 'asc' }, { id: 'asc' }] };
  const state = await prisma.$transaction(async (tx) => {
    const targets = { where, orderBy: { createdAt: 'asc' } };
    const [saved, bank, planned, work, debts, goals, budgets] = await Promise.all([
      tx.plan.findUnique({ where }),
      tx.bankLink.findUnique({ where, select: { balance: true, syncedAt: true, accountId: true } }),
      tx.schedule.findMany(ordered), tx.shift.findMany(ordered),
      tx.debt.findMany(targets), tx.savingsGoal.findMany(targets),
      tx.budget.findMany({ ...targets, where: { ...where, month: new Date(month) } }),
    ]);
    const since = [addDays(today, -102), ...[saved?.balanceAt, bank?.syncedAt].filter(Boolean)
      .map((date) => addDays(localDate(date, timezone), -1))].sort()[0];
    const history = await tx.transaction.findMany({
      where: { ...where, OR: [
        { occurredAt: { gte: startOfDay(since, timezone) } },
        { source: { in: ['demo_balance', 'demo_bank'] } },
      ] },
      orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
    });
    return { saved, bank, planned, work, debts, goals, budgets, history };
  }, { isolationLevel: 'RepeatableRead' });

  const { bank, saved } = state;
  const demo = state.history.find((row) => row.source === 'demo_balance');
  const linked = Boolean(bank?.accountId && bank.syncedAt && bank.balance != null);
  const linkedBalance = linked ? Number(bank.balance) : null;
  const plan = demo || (!linked && saved?.balance == null) ? null : publicPlan(saved);
  if (linked && plan) Object.assign(plan, { balance: linkedBalance, balanceAt: bank.syncedAt });
  const schedules = demo ? [] : state.planned.map(publicItem);
  const shifts = demo ? [] : state.work.map(publicItem);
  const budgets = demo ? [] : state.budgets.map(publicTarget);
  const goals = demo ? [] : state.goals.map(publicTarget);
  const debts = demo ? [] : state.debts.map(publicTarget);
  const history = demo ? state.history.filter((row) =>
    row.source === 'demo_bank' || row.source === 'demo_balance' || row.createdAt > demo.createdAt) : state.history;
  const current = [], previousTransactions = [];
  for (const row of history) {
    if (row.source === 'demo_balance') continue;
    const day = transactionDay(row, timezone);
    if (day > today) continue;
    if (day >= month) current.push(row);
    else if (day >= previousMonth) previousTransactions.push(row);
  }
  const options = {
    plan: plan ?? (linked ? { balance: linkedBalance, balanceAt: bank.syncedAt } : null),
    schedules, shifts, preferences, history, previousTransactions, now,
    debts, goals,
  };
  const result = buildMonthlyInsights(current, options);
  return {
    ...result, plan, schedules, shifts, linkedBalance, linkedAt: linked ? bank.syncedAt : null,
    preferences, transactionCount: current.length, budgets, goals, debts,
  };
}
