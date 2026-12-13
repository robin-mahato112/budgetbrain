import { cleanCategory } from './transactionImportService.js';
import { buildForecast, cents } from './forecast.js';
export { monthBounds } from './calendar.js';

const number = (value) => Number(value || 0);
const sumAmounts = (items, field = 'amount') => items.reduce((sum, item) => sum + cents(item[field]), 0) / 100;

const essentialCategories = new Set(['Groceries', 'Housing', 'Transport', 'Bills', 'Insurance', 'Debt']);
const lifestyleCategories = new Set(['Dining', 'Subscriptions', 'Other']);
const reviewCategories = ['Uncategorised', 'Mixed / Needs Review'];

export function buildMonthlyInsights(transactions, options = {}) {
  const previousTransactions = options.previousTransactions || [];
  const debts = options.debts || [];
  const goals = options.goals || [];
  const planning = buildForecast(options.history || transactions, options);
  const { moneyMode } = planning;
  const posted = transactions.filter((item) => item.source !== 'demo_balance');
  const incomeItems = posted.filter((item) => item.type === 'INCOME');
  const expenseItems = posted
    .filter((item) => item.type === 'EXPENSE')
    .map((item) => ({ ...item, category: cleanCategory(item.category, item.description || item.merchant, 'expense') }));
  const monthlyIncome = sumAmounts(incomeItems);
  const monthlyExpenses = sumAmounts(expenseItems);
  const previousExpenses = sumAmounts(previousTransactions.filter((item) => item.type === 'EXPENSE'));
  const byCategory = new Map();

  for (const item of expenseItems) {
    byCategory.set(item.category, (cents(byCategory.get(item.category)) + cents(item.amount)) / 100);
  }

  const reviewCategoryAmount = reviewCategories.reduce((sum, category) => sum + (byCategory.get(category) || 0), 0);
  const cleanCategoryEntries = [...byCategory.entries()].filter(([category]) => !reviewCategories.includes(category));
  const topCategoryEntry = cleanCategoryEntries.sort((a, b) => b[1] - a[1])[0] || ['None', 0];
  const highest = [...incomeItems, ...expenseItems].sort((a, b) => number(b.amount) - number(a.amount))[0] || null;
  const topCategoryShare = monthlyExpenses > 0 ? topCategoryEntry[1] / monthlyExpenses : 0;
  const essentialsSpending = sumCategories(byCategory, essentialCategories);
  const lifestyleSpending = sumCategories(byCategory, lifestyleCategories);
  const debtRepayments = byCategory.get('Debt') || 0;
  const savingsContribution = sumAmounts(posted.filter((item) => item.type === 'SAVING'));
  const currentSavings = sumAmounts(goals, 'current');
  const emergencySavings = sumAmounts(goals.filter((goal) => /emergency|buffer|rainy|safety/i.test(goal.name || '')), 'current');
  const essentialDaily = essentialsSpending > 0 ? essentialsSpending / 30 : 0;
  const emergencyDays = essentialDaily > 0 ? Math.floor(emergencySavings / essentialDaily) : 0;
  const oneMonthBufferGap = Math.max(0, cents(essentialsSpending) - cents(emergencySavings)) / 100;
  const committedBeforePayday = moneyMode.protectedMoney;
  const spendingChangePercent = previousExpenses > 0 ? Number((((monthlyExpenses - previousExpenses) / previousExpenses) * 100).toFixed(1)) : 0;
  const moneyLeaks = detectMoneyLeaks(expenseItems, previousTransactions, byCategory);
  const debtPressure = buildDebtPressure({ debts, monthlyIncome, debtRepayments });
  const health = buildFinancialHealth({
    monthlyIncome,
    monthlyExpenses,
    debtRepayments,
    emergencyDays,
    committedBeforePayday,
    categoryWarning: topCategoryShare >= 0.35 && topCategoryEntry[1] > 0,
  });

  return {
    monthlyIncome,
    monthlyExpenses,
    currentSavings,
    totalDebt: debtPressure.totalDebt,
    netSavings: (cents(monthlyIncome) - cents(monthlyExpenses)) / 100,
    essentialsSpending,
    lifestyleSpending,
    debtRepayments,
    savingsContribution,
    spendingChangePercent,
    topSpendingCategory: { category: topCategoryEntry[0], amount: topCategoryEntry[1], share: Number((topCategoryShare * 100).toFixed(1)) },
    ...planning,
    transactionCount: posted.length,
    spendingByCategory: [...byCategory].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    safeToSpendFormula: 'Current balance + confirmed income before payday − unpaid essentials − timing buffer',
    needsReviewTransactions: expenseItems.filter((item) => reviewCategories.includes(item.category)).length,
    highestTransaction: highest ? {
      merchant: highest.merchant,
      amount: number(highest.amount),
      type: highest.type.toLowerCase(),
      category: highest.category,
      occurredAt: highest.occurredAt,
    } : null,
    importedTransactions: posted.filter((item) => ['csv', 'demo_bank', 'linked_bank'].includes(item.source)).length,
    categoryWarning: buildCategoryWarning({ monthlyExpenses, topCategoryEntry, topCategoryShare, reviewCategoryAmount, protectedMoneyMissing: moneyMode.protectedMoneyMissing }),
    financialHealth: health,
    moneyLeaks,
    futureCashflow: {
      committedBeforePayday,
      items: moneyMode.breakdown.filter((entry) => entry.type === 'expense')
        .map(({ name, amount, date }) => ({ label: name, amount, date })),
      warning: monthlyIncome > 0 && committedBeforePayday / monthlyIncome >= 0.35
        ? `${committedBeforePayday.toFixed(0)} is already committed before payday.`
        : '',
    },
    debtPressure,
    emergencyBuffer: {
      current: emergencySavings,
      essentialMonthly: essentialsSpending,
      daysCovered: emergencyDays,
      monthsCovered: essentialDaily > 0 ? Number((emergencyDays / 30).toFixed(1)) : 0,
      milestoneDays: 30,
      oneMonthGap: oneMonthBufferGap,
      message: essentialDaily > 0
        ? `You can cover ${emergencyDays} days of essential expenses.`
        : 'Add essential expenses to estimate your emergency buffer.',
    },
  };
}

export function buildAiFinancialContext(transactions, options = {}) {
  return buildAiFinancialContextFromInsights(buildMonthlyInsights(transactions, options));
}

// No merchant names, custom category text, documents, plan labels or other user-provided strings.
export function buildAiFinancialContextFromInsights(insights) {
  const { moneyMode: mode, topSpendingCategory: top } = insights;
  const safeCategory = essentialCategories.has(top.category) || lifestyleCategories.has(top.category) ? top.category : 'Other';
  return [
    'User financial context for the current month. Explain the supplied numbers without recalculating.',
    `Mode: ${mode.name}`,
    `Income: ${insights.monthlyIncome.toFixed(2)}`,
    `Expenses: ${insights.monthlyExpenses.toFixed(2)}`,
    `Net savings: ${insights.netSavings.toFixed(2)}`,
    `Current balance: ${mode.hasBalance ? mode.currentBalance.toFixed(2) : 'Not set'}`,
    `Confirmed income before payday: ${mode.confirmedIncome.toFixed(2)}`,
    `Protected money: ${mode.protectedMoney.toFixed(2)}`,
    `Timing buffer: ${mode.timingBuffer.toFixed(2)}`,
    `Days until payday: ${mode.daysUntilPayday}`,
    `Safe to spend: ${mode.status === 'setup' ? 'Setup required' : mode.guiltFreeSpending.toFixed(2)}`,
    `Recovery gap: ${mode.recoveryGap.toFixed(2)}`,
    `Confidence: ${insights.confidence.level}`,
    `Money pressure: ${insights.moneyPressure.level}`,
    `Essentials spending: ${insights.essentialsSpending.toFixed(2)}`,
    `Lifestyle spending: ${insights.lifestyleSpending.toFixed(2)}`,
    `Top spending category: ${safeCategory} (${top.amount.toFixed(2)})`,
    `Imported transaction count: ${insights.importedTransactions}`,
    'Use this data only for general educational budgeting guidance.',
  ].join('\n');
}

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

function sumCategories(byCategory, categories) {
  return [...categories].reduce((sum, category) => sum + cents(byCategory.get(category)), 0) / 100;
}

function buildCategoryWarning({ monthlyExpenses, topCategoryEntry, topCategoryShare, reviewCategoryAmount, protectedMoneyMissing }) {
  if (monthlyExpenses <= 0 && !protectedMoneyMissing) {
    return 'No expense pattern detected yet. Import transactions to see spending insights.';
  }
  if (reviewCategoryAmount > 0) {
    return 'Some transactions need review before BudgetBrain can give accurate spending insights.';
  }
  if (topCategoryShare >= 0.35 && topCategoryEntry[1] > 0 && topCategoryEntry[0] !== 'None') {
    return `Your highest spending category this month is ${topCategoryEntry[0]} at ${topCategoryEntry[1].toFixed(0)}.`;
  }
  if (protectedMoneyMissing) return 'Add rent, bills and a payday plan to see what is safe to spend.';
  return '';
}

function detectMoneyLeaks(expenseItems, previousTransactions, byCategory) {
  const leaks = [];
  const smallFood = expenseItems.filter((item) => ['Dining', 'Groceries'].includes(item.category) && number(item.amount) <= 25);
  const smallFoodTotal = sumAmounts(smallFood);
  if (smallFood.length >= 5) {
    leaks.push({
      title: 'Frequent small purchases',
      message: `You spent ${smallFoodTotal.toFixed(0)} across ${smallFood.length} small food purchases this month.`,
    });
  }

  const subscriptionTotal = sumAmounts(expenseItems.filter((item) => item.category === 'Subscriptions'));
  if (subscriptionTotal > 0) {
    leaks.push({ title: 'Subscription check', message: `You have ${subscriptionTotal.toFixed(0)} in subscriptions this month.` });
  }

  const previousByCategory = new Map();
  for (const item of previousTransactions.filter((tx) => tx.type === 'EXPENSE')) {
    previousByCategory.set(item.category, (previousByCategory.get(item.category) || 0) + number(item.amount));
  }
  for (const [category, amount] of byCategory) {
    const previous = previousByCategory.get(category) || 0;
    if (previous > 0 && amount > previous * 1.3) {
      leaks.push({ title: 'Spending spike', message: `${category} increased by ${Math.round(((amount - previous) / previous) * 100)}% compared to last month.` });
      break;
    }
  }

  const merchants = new Map();
  for (const { merchant } of expenseItems) merchants.set(merchant, (merchants.get(merchant) || 0) + 1);
  const repeated = [...merchants].find(([, count]) => count >= 4);
  if (repeated) {
    leaks.push({ title: 'Repeated merchant', message: `${repeated[0]} appeared ${repeated[1]} times this month.` });
  }

  return leaks;
}

function buildDebtPressure({ debts, monthlyIncome, debtRepayments }) {
  const highestInterest = [...debts].sort((a, b) => number(b.annualRate) - number(a.annualRate))[0] || null;
  const debtRatio = monthlyIncome > 0 ? Number(((debtRepayments / monthlyIncome) * 100).toFixed(1)) : 0;
  return {
    totalDebt: sumAmounts(debts, 'balance'),
    repaymentRatio: debtRatio,
    highestInterestDebt: highestInterest ? {
      name: highestInterest.name,
      rate: number(highestInterest.annualRate),
      balance: number(highestInterest.balance),
    } : null,
    warning: debtRatio >= 20 ? `Debt repayments take ${debtRatio}% of monthly income.` : '',
    focusFirst: highestInterest ? `Your highest-interest debt is ${highestInterest.name}. Consider comparing avalanche and snowball payoff strategies.` : '',
  };
}

function buildFinancialHealth({ monthlyIncome, monthlyExpenses, debtRepayments, emergencyDays, committedBeforePayday, categoryWarning }) {
  const reasons = [];
  let score = 0;
  const expenseRatio = monthlyIncome > 0 ? (monthlyExpenses / monthlyIncome) * 100 : 0;
  const debtRatio = monthlyIncome > 0 ? (debtRepayments / monthlyIncome) * 100 : 0;
  const committedRatio = monthlyIncome > 0 ? (committedBeforePayday / monthlyIncome) * 100 : 0;

  if (monthlyIncome <= 0) {
    score += 2;
    reasons.push('No income is recorded for this month.');
  }
  if (expenseRatio >= 95) {
    score += 3;
    reasons.push(`Your expenses are ${Math.round(expenseRatio)}% of income.`);
  } else if (expenseRatio >= 80) {
    score += 2;
    reasons.push(`Your expenses are ${Math.round(expenseRatio)}% of income.`);
  }
  if (debtRatio >= 25) {
    score += 2;
    reasons.push(`Debt repayments take ${Math.round(debtRatio)}% of income.`);
  }
  if (emergencyDays < 30) {
    score += 1;
    reasons.push('You have less than one month of emergency savings.');
  }
  if (committedRatio >= 35) {
    score += 1;
    reasons.push(`${committedBeforePayday.toFixed(0)} is already committed before payday.`);
  }
  if (monthlyIncome > 0 && monthlyExpenses > monthlyIncome) {
    score += 3;
    reasons.push('Your net cashflow is negative this month.');
  }
  if (categoryWarning) score += 1;

  const status = score >= 6 ? 'Critical' : score >= 4 ? 'High Pressure' : score >= 2 ? 'Watch Carefully' : 'Healthy';
  return { status, reasons };
}
