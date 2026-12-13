import { AppError } from '../lib/errors.js';
import { withBankLock } from './bankLock.js';
import { prisma } from '../lib/prisma.js';
import {
  connectDemoBank,
  disconnectDemoBank,
  getDemoBalances,
  getDemoTransactions,
  listDemoBankScenarios,
  syncDemoAccounts,
} from './bankProviders/mockBankProvider.js';

const demoSources = ['demo_bank', 'demo_balance'];

export function getDemoScenarios(timezone) {
  return listDemoBankScenarios(timezone);
}

export async function connectBank(userId, scenario = 'freedom', timezone) {
  const connection = await connectDemoBank(scenario, timezone);
  return syncScenario(userId, connection);
}

export async function syncAccounts(userId, scenario = 'freedom', timezone) {
  const connection = await syncDemoAccounts({ scenario }, timezone);
  return syncScenario(userId, connection);
}

export async function getBalances(userId) {
  const snapshot = await prisma.transaction.findFirst({
    where: { userId, source: 'demo_balance' },
    orderBy: { createdAt: 'desc' },
  });
  return snapshot ? [{ name: snapshot.merchant, balance: Number(snapshot.amount), lastSyncedAt: snapshot.createdAt }] : [];
}

export async function getTransactions(userId) {
  return prisma.transaction.findMany({
    where: { userId, source: 'demo_bank' },
    orderBy: { occurredAt: 'desc' },
  });
}

export async function disconnectBank(userId) {
  await disconnectDemoBank();
  const deleted = await withBankLock(userId, (tx) => tx.transaction.deleteMany({
    where: { userId, source: { in: demoSources } },
  }));
  return { disconnected: true, removed: deleted.count };
}

async function syncScenario(userId, connection) {
  const [balances, transactions] = await Promise.all([
    getDemoBalances(connection),
    getDemoTransactions(connection),
  ]);
  const balance = balances[0]?.balance || 0;
  const syncedAt = new Date();

  const data = [
    {
      userId,
      merchant: 'Demo bank balance',
      description: `Demo ${connection.label} balance snapshot. Balance: ${balance}. Next payday: ${connection.nextPayday}.`,
      category: 'Balance Snapshot',
      amount: balance,
      type: 'SAVING',
      occurredAt: syncedAt,
      source: 'demo_balance',
    },
    ...transactions.map((transaction) => ({ ...transaction, userId, source: 'demo_bank' })),
  ];

  await withBankLock(userId, async (tx) => {
    if (await tx.bankLink.findUnique({ where: { userId }, select: { userId: true } })) {
      throw new AppError(409, 'BANK_LINK_ACTIVE', 'Disconnect your bank before switching to a demo.');
    }
    await tx.transaction.deleteMany({ where: { userId, source: { in: demoSources } } });
    await tx.transaction.createMany({ data });
  });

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
