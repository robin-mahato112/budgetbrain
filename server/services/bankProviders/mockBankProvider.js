import { AppError } from '../../lib/errors.js';
import { addDays, localDate } from '../calendar.js';

// Fixtures use explicit categories. Merchant description matching is tested separately.
const scenarios = {
  freedom: {
    label: 'Freedom Demo',
    balance: 900,
    transactions: [
      income('Salary', 1400),
      expense('Rent', 300, 'Housing'),
      expense('Woolworths', 82.4, 'Groceries'),
      expense('Petrol', 65.2, 'Transport'),
      expense('Phone bill', 45, 'Bills'),
      expense('Netflix', 22.99, 'Subscriptions'),
      expense('Cafe', 18.5, 'Dining'),
      expense('Loan repayment', 180, 'Debt'),
    ],
  },
  watch: {
    label: 'Watch Demo',
    balance: 620,
    transactions: [
      income('Salary', 1400),
      expense('Rent', 300, 'Housing'),
      expense('Phone bill', 45, 'Bills'),
      expense('Loan repayment', 180, 'Debt'),
      expense('Fuel estimate', 15, 'Transport'),
      expense('Dining', 180, 'Dining'),
      expense('Clothes', 120, 'Other'),
      expense('Concert ticket', 55, 'Other'),
    ],
  },
  recovery: {
    label: 'Recovery Demo',
    balance: -180,
    transactions: [
      income('Salary', 1400),
      expense('Food basics', 90, 'Groceries'),
      expense('Transport', 70, 'Transport'),
      expense('Overdraft fee', 15, 'Other'),
      expense('Dining', 45, 'Dining'),
      expense('Clothes', 60, 'Other'),
      expense('Emergency shortfall', 1400, 'Other'),
    ],
  },
  student: {
    label: 'Student Worker Demo',
    balance: 480,
    transactions: [
      income('Kitchen job payroll', 850),
      expense('Room rent', 250, 'Housing'),
      expense('Opal transport', 50, 'Transport'),
      expense('Aldi groceries', 90, 'Groceries'),
      expense('Phone bill', 35, 'Bills'),
      expense('University study cost', 40, 'Other'),
      expense('Cafe', 28, 'Dining'),
    ],
  },
  renter: {
    label: 'Renter Demo',
    balance: 760,
    transactions: [
      income('Payroll', 1200),
      expense('Rent', 420, 'Housing'),
      expense('Groceries', 120, 'Groceries'),
      expense('Transport', 80, 'Transport'),
      expense('Electricity bill', 90, 'Bills'),
      expense('Debt repayment', 100, 'Debt'),
      expense('Takeaway', 55, 'Dining'),
    ],
  },
};

export function listDemoBankScenarios(timezone = 'Australia/Sydney', now = new Date()) {
  const nextPayday = addDays(localDate(now, timezone), 5);
  return Object.entries(scenarios).map(([id, scenario]) => ({
    id, label: scenario.label, balance: scenario.balance, nextPayday,
  }));
}

// The server and the browser-only demo share the same fixtures and dates.
export function demoScenario(scenarioId = 'freedom', timezone = 'Australia/Sydney', now = new Date()) {
  if (typeof scenarioId !== 'string' || !Object.hasOwn(scenarios, scenarioId)) {
    throw new AppError(400, 'UNKNOWN_SCENARIO', 'Select a valid demo scenario.');
  }
  const scenario = scenarios[scenarioId];
  return {
    ...scenario,
    scenario: scenarioId,
    nextPayday: addDays(localDate(now, timezone), 5),
    transactions: scenario.transactions.map((entry) => ({ ...entry, occurredAt: now })),
    provider: 'mock-bank',
    connectedAt: now,
    disclaimer: 'This is demo bank data for portfolio/testing only. No real bank account is connected.',
  };
}

export async function connectDemoBank(scenarioId, timezone) {
  return demoScenario(scenarioId, timezone);
}

export function demoRows(connection, balance, transactions, syncedAt) {
  return [
    {
      merchant: 'Demo bank balance',
      description: `Demo ${connection.label} balance snapshot. Balance: ${balance}. Next payday: ${connection.nextPayday}.`,
      category: 'Balance Snapshot',
      amount: balance,
      type: 'SAVING',
      occurredAt: syncedAt,
      source: 'demo_balance',
    },
    ...transactions.map((transaction) => ({ ...transaction, source: 'demo_bank' })),
  ];
}

export function demoSyncResult(connection, balance, syncedAt) {
  return {
    connected: true,
    scenario: connection.scenario,
    scenarioLabel: connection.label,
    balance,
    nextPayday: connection.nextPayday,
    lastSyncedAt: syncedAt,
    confidenceLevel: 'High',
    disclaimer: connection.disclaimer,
    message: 'Demo bank connected successfully. Transactions and balance synced.',
  };
}

export async function syncDemoAccounts(connection, timezone) {
  return connectDemoBank(connection.scenario, timezone);
}

export async function getDemoBalances(connection) {
  return [{ id: `demo-${connection.scenario}-spend`, name: 'Demo Everyday Account', balance: connection.balance }];
}

export async function getDemoTransactions(connection) {
  return connection.transactions;
}

export async function disconnectDemoBank() {
  return { disconnected: true };
}

function income(merchant, amount) {
  return { merchant, description: merchant, amount, type: 'INCOME', category: 'Income' };
}

function expense(merchant, amount, category) {
  return { merchant, description: merchant, amount, type: 'EXPENSE', category };
}
