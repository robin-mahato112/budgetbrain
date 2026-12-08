import { prisma } from '../lib/prisma.js';
import { withLockedPlan } from '../lib/withLockedPlan.js';
import {
  connectDemoBank,
  disconnectDemoBank,
  getDemoBalances,
  listDemoBankScenarios,
  syncDemoAccounts,
} from './bankProviders/mockBankProvider.js';
import { DemoBankProvider } from './financialSources/DemoBankProvider.js';
import { toPrismaTransaction } from './transactionNormalizationService.js';

const demoSources = ['demo_bank', 'demo_balance'];
const demoProvider = new DemoBankProvider();

export function getDemoScenarios() {
  return listDemoBankScenarios();
}

export async function connectBank(userId, scenario = 'freedom') {
  const connection = await connectDemoBank(scenario);
  return syncScenario(userId, connection);
}

export async function syncAccounts(userId, scenario = 'freedom') {
  const connection = await syncDemoAccounts({ scenario });
  return syncScenario(userId, connection);
}

export async function getBalances(userId) {
  const snapshot = await prisma.transaction.findFirst({
    where: { userId, source: 'demo_balance', deletedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  return snapshot ? [{ name: snapshot.merchant, balance: Number(snapshot.amount), lastSyncedAt: snapshot.createdAt }] : [];
}

export async function getTransactions(userId) {
  return prisma.transaction.findMany({
    where: { userId, source: 'demo_bank', deletedAt: null },
    orderBy: { occurredAt: 'desc' },
  });
}

export async function disconnectBank(userId) {
  await disconnectDemoBank();
  const deleted = await withLockedPlan(userId, tx => tx.transaction.deleteMany({
    where: { userId, source: { in: demoSources } },
  }));
  return { disconnected: true, removed: deleted.count };
}

async function syncScenario(userId, connection) {
  const [balances, transactions] = await Promise.all([
    getDemoBalances(connection),
    demoProvider.getTransactions(connection),
  ]);
  const balance = balances[0]?.balance || 0;
  const syncedAt = new Date();

  const rows = [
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
    ...transactions.map((transaction) => toPrismaTransaction(userId, transaction)),
  ];
  await withLockedPlan(userId, async tx => {
    await tx.transaction.deleteMany({ where: { userId, source: { in: demoSources } } });
    await tx.transaction.createMany({ data: rows });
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
    message: 'Fictional sample history loaded. No bank is connected; manual payday settings were kept.',
  };
}
