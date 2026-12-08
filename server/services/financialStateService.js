import { prisma } from '../lib/prisma.js';
import { merchantKey } from './categorisationService.js';
import { calculateSafeToSpend } from './safeToSpendService.js';
import { day, sydneyDay, occurrenceDates, MAX_FORECAST_DAYS, CALCULATION_TIMEZONE } from './scheduleService.js';
import { fromCents, toCents, sumCents } from '../lib/money.js';
import { balanceFreshness } from './paydayCycleService.js';
import { moneyPressure } from './moneyPressureService.js';

const money = (value) => Number(value || 0);
const DAY = 86400000;

export async function getFinancialState(userId, now = new Date(), db = prisma) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true, baseCurrency: true, currentBalance: true, expectedIncome: true, safetyBuffer: true,
      nextPayday: true, paydayConfirmed: true, noEssentialsConfirmed: true,
      balanceUpdatedAt: true, lastPayday: true, lastActualIncome: true, incomeVaries: true,
      incomeFrequency: true, onboardingCompletedAt: true, updatedAt: true,
    },
  });
  if (!user) return null;

  const [protectedCosts, recurringPatterns, debts, recentTransactions, balanceSnapshot] = await Promise.all([
    db.protectedCost.findMany({ where: { userId }, orderBy: { nextDueDate: 'asc' } }),
    db.recurringTransactionPattern.findMany({ where: { userId }, orderBy: { nextExpectedAt: 'asc' } }),
    db.debt.findMany({ where: { userId } }),
    db.transaction.findMany({ where: { userId, deletedAt: null, source: { not: 'demo_balance' } }, orderBy: { occurredAt: 'desc' }, take: 100 }),
    db.transaction.findFirst({ where: { userId, source: 'demo_balance', deletedAt: null }, orderBy: { createdAt: 'desc' } }),
  ]);

  return buildFinancialState({ user, protectedCosts, recurringPatterns, debts, recentTransactions, balanceSnapshot, now });
}

export function buildFinancialState({ user, protectedCosts = [], recurringPatterns = [], debts = [], recentTransactions = [], balanceSnapshot = null, now = new Date() }) {
  const payday = validDate(user.nextPayday);
  const today = sydneyDay(now);
  const daysUntilPayday = payday ? Math.ceil((payday - today) / DAY) : null;
  const validWindow = daysUntilPayday !== null && daysUntilPayday >= 0 && daysUntilPayday <= MAX_FORECAST_DAYS;
  const currency = user.baseCurrency || 'AUD';
  const balanceKnown = user.currentBalance !== null && user.currentBalance !== undefined || Boolean(balanceSnapshot);
  const availableBalance = user.currentBalance === null || user.currentBalance === undefined
    ? money(balanceSnapshot?.amount)
    : money(user.currentBalance);

  const protectedOccurrences = validWindow
    ? protectedCosts.filter((cost) => cost.enabled !== false).flatMap((cost) => occurrencesBeforePayday(cost, today, payday))
    : [];
  const confirmedRecurring = validWindow
    ? recurringPatterns.filter((pattern) => pattern.protectionStatus === 'PROTECTED' && (!pattern.currency || pattern.currency === currency)).flatMap((pattern) => recurringDates(pattern, today, payday).map((dueDate) => ({ ...pattern, dueDate, recurringPatternId: pattern.id })))
    : [];
  const obligations = [...protectedOccurrences];
  const duplicateReasons = [];
  const excludedObligations = [];
  const exclude = (item, reason, source = 'PROTECTED_COST') => excludedObligations.push({
    id: item.id, name: item.name || item.description, amount: money(item.amount), amountCents: toCents(item.amount),
    dueDate: validDate(item.nextDueDate || item.nextExpectedAt || item.dueDate)?.toISOString().slice(0, 10) || null,
    source, reason,
  });
  for (const cost of protectedCosts) {
    if (cost.enabled === false) exclude(cost, 'Paused by you');
    else if (cost.classification === 'OPTIONAL') exclude(cost, 'Optional: not protected');
    else if (!validWindow) exclude(cost, 'Confirm a current payday window');
    else if (!occurrencesBeforePayday(cost, today, payday).length) exclude(cost, 'No occurrence in this payday window');
  }
  for (const pattern of recurringPatterns) {
    if (pattern.protectionStatus !== 'PROTECTED') exclude(pattern, pattern.protectionStatus === 'PENDING' ? 'Awaiting your review' : 'Ignored by you', 'RECURRING');
    else if (pattern.currency && pattern.currency !== currency) exclude(pattern, 'Currency differs from the plan; review required', 'RECURRING');
    else if (!validWindow) exclude(pattern, 'Confirm a current payday window', 'RECURRING');
    else if (!recurringDates(pattern, today, payday).length) exclude(pattern, 'No occurrence in this payday window', 'RECURRING');
  }

  for (const recurring of confirmedRecurring) {
    const duplicate = protectedOccurrences.find((cost) => cost.kind !== 'OPTIONAL' && sameObligation(cost, recurring));
    if (duplicate) {
      duplicateReasons.push(`${recurring.description} matched an existing protected cost and was counted once.`);
      exclude({ ...recurring, nextExpectedAt: recurring.dueDate }, 'Already counted as a protected cost', 'RECURRING');
      continue;
    }
    obligations.push({
      id: `recurring:${recurring.id}:${recurring.dueDate.toISOString().slice(0, 10)}`, recurringPatternId: recurring.id, merchant: recurring.description,
      description: recurring.description, amount: money(recurring.amount), dueDate: recurring.dueDate, currency,
      category: 'RECURRING', kind: 'FIXED', source: 'RECURRING', confirmed: true,
    });
  }

  if (validWindow && daysUntilPayday <= 31) {
    for (const debt of debts) {
      const candidate = {
        id: `debt:${debt.id}`, merchant: debt.name, description: debt.name, amount: money(debt.minimumPayment),
        dueDate: payday, category: 'DEBT', kind: 'FIXED', source: 'DEBT', confirmed: true, estimatedDate: true,
      };
      if (!obligations.some((item) => sameObligation(item, candidate))) obligations.push(candidate);
    }
  }

  const calculation = calculateSafeToSpend({
    currentBalance: availableBalance,
    confirmedIncomeBeforePayday: 0,
    obligations,
    safetyBuffer: money(user.safetyBuffer),
    daysUntilPayday,
  });
  const safeToSpend = calculation.rawSafeToSpend;
  const protectedCount = protectedCosts.filter((item) => item.enabled !== false && item.classification !== 'OPTIONAL').length + recurringPatterns.filter((item) => item.protectionStatus === 'PROTECTED').length;
  const essentialCount = protectedCount + debts.filter(debt => money(debt.minimumPayment) > 0).length;
  const noEssentialsConfirmed = essentialCount === 0 && user.noEssentialsConfirmed === true;
  const essentialsReviewed = essentialCount > 0 || noEssentialsConfirmed;
  const checks = [
    { id: 'balance', ok: balanceKnown, label: balanceKnown ? 'Current balance entered' : 'Enter your current balance', href: '/payday-setup' },
    { id: 'payday', ok: validWindow && Boolean(user.paydayConfirmed), label: validWindow && user.paydayConfirmed ? 'Upcoming payday confirmed' : 'Confirm your next payday', href: '/payday-setup' },
    { id: 'essentials', ok: essentialsReviewed, label: essentialCount > 0 ? 'Essential costs configured' : noEssentialsConfirmed ? 'You confirmed you have no essential bills' : 'Add essential costs or confirm you have none', href: '/protected-essentials' },
    { id: 'currency', ok: !recurringPatterns.some((item) => item.protectionStatus === 'PROTECTED' && item.currency && item.currency !== currency), label: 'Review recurring payments in another currency', href: '/protected-essentials' },
  ];
  const ready = checks.every((item) => item.ok);
  const mode = !ready ? 'SETUP' : safeToSpend < 0 ? 'RECOVERY' : 'NORMAL';
  const shortfall = Math.max(0, -safeToSpend);
  const pressure = moneyPressure({ safeToSpend, availableBalance, daysUntilPayday, protectedAmount: calculation.protectedMoney, safetyBuffer: money(user.safetyBuffer) });
  const pendingRecurring = recurringPatterns.filter((item) => item.protectionStatus === 'PENDING').length;
  const unknownTransactions = recentTransactions.filter((item) => ['Uncategorised', 'Mixed / Needs Review'].includes(item.category)).length;
  const latestTransaction = recentTransactions[0]?.createdAt || recentTransactions[0]?.occurredAt || balanceSnapshot?.createdAt || null;
  const confidence = confidenceState({
    paydayConfirmed: validWindow && Boolean(user.paydayConfirmed),
    protectedCount: essentialCount, noEssentialsConfirmed,
    pendingRecurring,
    unknownTransactions,
    latestTransaction,
    now,
  });
  const adjustments = recoveryAdjustments(calculation.obligations, shortfall);

  return {
    currency,
    noEssentialsConfirmed,
    hasActiveEssentials: essentialCount > 0,
    balanceFreshness: balanceFreshness(user.balanceUpdatedAt, now),
    incomeVaries: Boolean(user.incomeVaries),
    incomeFrequency: user.incomeFrequency || 'WEEKLY',
    lastPayday: validDate(user.lastPayday)?.toISOString().slice(0, 10) || null,
    lastActualIncome: user.lastActualIncome == null ? null : money(user.lastActualIncome),
    planRevision: user.updatedAt ? new Date(user.updatedAt).toISOString() : null,
    status: !ready ? 'SETUP_INCOMPLETE' : safeToSpend < 0 ? 'SHORTFALL' : pressure.level === 'LOW' ? 'HEALTHY' : 'TIGHT',
    calculationTimezone: CALCULATION_TIMEZONE,
    window: { from: today.toISOString().slice(0, 10), through: payday?.toISOString().slice(0, 10) || null, includesPayday: true },
    readiness: { ready, checks },
    balanceSource: user.currentBalance !== null && user.currentBalance !== undefined ? 'MANUAL' : balanceSnapshot ? 'DEMO' : 'MISSING',
    assumptions: ['Current balance is a snapshot: reconcile it in Payday Setup after spending or importing history.', 'Expected payday income is not available to spend today.', ...(debts.length ? ['Debt minimums are estimated at payday because debt due dates are not yet recorded.'] : [])],
    availableBalance,
    expectedIncome: money(user.expectedIncome),
    protectedAmount: calculation.protectedMoney,
    protectedAmountCents: calculation.protectedMoneyCents,
    availableBalanceCents: toCents(availableBalance),
    upcomingObligationsTotal: fromCents(sumCents(calculation.obligations.map((item) => item.amount))),
    upcomingObligationsTotalCents: sumCents(calculation.obligations.map((item) => item.amount)),
    safetyBuffer: money(user.safetyBuffer),
    safeToSpend,
    safeToSpendCents: calculation.safeToSpendCents,
    safetyBufferCents: toCents(user.safetyBuffer),
    dailySafeToSpend: ready ? calculation.dailySafeToSpend : null,
    dailySafeToSpendCents: ready ? calculation.dailySafeToSpendCents : null,
    daysUntilPayday,
    nextPayday: payday?.toISOString().slice(0, 10) || null,
    moneyPressure: ready ? pressure.level : 'UNKNOWN',
    moneyPressureReasons: pressure.reasons,
    mode,
    shortfall,
    confidence: ready ? confidence.level : 'LOW',
    confidenceReasons: confidence.reasons,
    confidenceChecks: confidence.checks,
    upcomingObligations: calculation.obligations.map(publicObligation).sort((left, right) => left.dueDate.localeCompare(right.dueDate)),
    recurringNeedsReview: recurringPatterns.filter((item) => item.protectionStatus === 'PENDING').map(publicRecurring),
    duplicateReasons,
    excludedObligations,
    recoveryAdjustments: adjustments,
    recentTransactions: recentTransactions.slice(0, 8).map(publicTransaction),
    calculatedAt: now.toISOString(),
  };
}

function recurringDates(pattern, today, payday) {
  const firstDue = day(pattern.nextExpectedAt);
  if (!firstDue) return [];
  const start = today > firstDue ? today : firstDue;
  return occurrenceDates(pattern.scheduleAnchor || firstDue, pattern.cadence, start, payday);
}

function occurrencesBeforePayday(cost, today, payday) {
  return occurrenceDates(cost.nextDueDate, cost.frequency || 'ONE_TIME', today, payday).map((due) => ({
      id: `protected:${cost.id}:${due.toISOString().slice(0, 10)}`, protectedCostId: cost.id,
      recurringPatternId: cost.recurringPatternId, merchant: cost.name, description: cost.name,
      amount: money(cost.amount), originalAmount: cost.originalAmount === null ? null : money(cost.originalAmount),
      currency: cost.currency, dueDate: new Date(due), category: cost.category,
      kind: cost.classification, source: 'PROTECTED_COST', confirmed: true,
    }));
}

function sameObligation(left, right) {
  const linked = left.recurringPatternId && left.recurringPatternId === right.recurringPatternId;
  const leftName = merchantKey(left.merchant || left.description);
  const rightName = merchantKey(right.merchant || right.description);
  const nameMatch = leftName && rightName && leftName === rightName;
  const amountMatch = toCents(left.amount) === toCents(right.amount);
  const leftDate = validDate(left.dueDate); const rightDate = validDate(right.dueDate);
  const dateMatch = Boolean(leftDate && rightDate && leftDate.getTime() === rightDate.getTime());
  return Boolean((linked || nameMatch && amountMatch) && dateMatch);
}

function confidenceState({ paydayConfirmed, protectedCount, noEssentialsConfirmed, pendingRecurring, unknownTransactions, latestTransaction, now }) {
  const ageDays = latestTransaction ? (now - new Date(latestTransaction)) / DAY : Infinity;
  const checks = [
    [paydayConfirmed, 'Payday confirmed', 'Payday is missing or unconfirmed'],
    [protectedCount > 0 || noEssentialsConfirmed, noEssentialsConfirmed ? 'You confirmed you have no essential bills' : `${protectedCount} protected costs configured`, 'No protected costs configured'],
    [ageDays <= 7, 'Transactions updated recently', 'Transaction data is stale or missing'],
    [(protectedCount > 0 || noEssentialsConfirmed) && pendingRecurring === 0, 'Recurring payments reviewed', pendingRecurring ? `${pendingRecurring} recurring payments need review` : 'Recurring review needs financial data'],
    [Boolean(latestTransaction) && unknownTransactions === 0, 'No major unknown transactions', unknownTransactions ? `${unknownTransactions} transactions need categorisation` : 'Transaction categorisation needs current data'],
  ];
  const score = checks.filter(([ok]) => ok).length;
  return { level: score >= 4 ? 'HIGH' : score >= 2 ? 'MEDIUM' : 'LOW', reasons: checks.map(([ok, yes, no]) => ok ? yes : no), checks: checks.map(([ok, yes, no]) => ({ ok: Boolean(ok), label: ok ? yes : no })) };
}

function recoveryAdjustments(obligations, shortfall) {
  if (!shortfall) return [];
  const candidates = [
    ...obligations.filter((item) => item.kind === 'ADJUSTABLE_ESSENTIAL').map((item) => ({ label: item.description, amount: Math.floor(toCents(item.amount) * 15 / 100), classification: 'ADJUSTABLE_ESSENTIAL' })),
  ];
  // Past spending is not recoverable cash; do not claim that pausing it closes today's gap.
  let remaining = toCents(shortfall);
  return candidates.map((item) => { const usable = Math.min(item.amount, remaining); remaining = Math.max(0, remaining - usable); return { ...item, amount: fromCents(usable), remainingGap: fromCents(remaining) }; }).filter((item) => item.amount > 0);
}

function publicObligation(item) { return { id: item.id, protectedCostId: item.protectedCostId || null, recurringPatternId: item.recurringPatternId || null, name: item.description, amount: money(item.amount), originalAmount: item.originalAmount, currency: item.currency || 'AUD', dueDate: validDate(item.dueDate)?.toISOString().slice(0, 10), category: item.category, classification: item.kind, source: item.source, estimatedDate: Boolean(item.estimatedDate) }; }
function publicRecurring(item) { return { id: item.id, description: item.description, amount: money(item.amount), currency: item.currency, cadence: item.cadence, nextExpectedAt: item.nextExpectedAt, confidence: money(item.confidence), protectionStatus: item.protectionStatus }; }
function publicTransaction(item) { return { id: item.id, merchant: item.merchant, description: item.description, category: item.category, amount: item.type === 'INCOME' ? money(item.amount) : -money(item.amount), type: item.type.toLowerCase(), occurredAt: item.occurredAt, source: item.source }; }
function validDate(value) { return day(value); }
