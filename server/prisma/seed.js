import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { getDemoTransactions } from '../services/bankProviders/mockBankProvider.js';
import { sydneyDay } from '../services/scheduleService.js';

const prisma = new PrismaClient();

const main = async () => {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    throw new Error('Production seeding is disabled. Set ALLOW_PRODUCTION_SEED=true only for an intentional demo environment.');
  }

  const passwordHash = await bcrypt.hash('DemoPassword123', 12);
  const user = await prisma.user.upsert({
    where: { email: 'demo@budgetbrain.local' },
    update: { name: 'Demo User', passwordHash, currentBalance: 1248.37, expectedIncome: 784.65, incomeFrequency: 'FORTNIGHTLY', safetyBuffer: 137.29, nextPayday: addDays(12), paydayConfirmed: true },
    create: {
      name: 'Demo User',
      email: 'demo@budgetbrain.local',
      passwordHash,
      currentBalance: 1248.37,
      expectedIncome: 784.65,
      incomeFrequency: 'FORTNIGHTLY',
      safetyBuffer: 137.29,
      nextPayday: addDays(12),
      paydayConfirmed: true,
    },
  });

  await prisma.protectedCost.deleteMany({ where: { userId: user.id } });
  await prisma.recurringTransactionPattern.deleteMany({ where: { userId: user.id } });
  await prisma.transaction.deleteMany({ where: { userId: user.id } });
  await prisma.budget.deleteMany({ where: { userId: user.id } });
  await prisma.savingsGoal.deleteMany({ where: { userId: user.id } });
  await prisma.debt.deleteMany({ where: { userId: user.id } });
  await prisma.chat.deleteMany({ where: { userId: user.id } });
  await prisma.aiUsage.deleteMany({ where: { userId: user.id } });

  const month = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  await prisma.budget.createMany({
    data: [
      { userId: user.id, category: 'Housing', limit: 2100, month, color: '#5f7df7' },
      { userId: user.id, category: 'Food', limit: 900, month, color: '#e59b4a' },
      { userId: user.id, category: 'Transport', limit: 600, month, color: '#45a889' },
      { userId: user.id, category: 'Lifestyle', limit: 500, month, color: '#d7667a' },
    ],
  });

  await prisma.transaction.createMany({
    data: (await getDemoTransactions({ scenario: 'watch' })).map(item => ({ ...item, userId: user.id, source: 'demo_bank' })),
  });

  await prisma.protectedCost.createMany({ data: [
    { userId: user.id, name: 'Room rent', category: 'HOUSING', classification: 'FIXED', amount: 278.65, originalAmount: 278.65, currency: 'AUD', frequency: 'WEEKLY', nextDueDate: addDays(-5) },
    { userId: user.id, name: 'Groceries estimate', category: 'GROCERIES', classification: 'ADJUSTABLE_ESSENTIAL', amount: 68.45, originalAmount: 68.45, currency: 'AUD', frequency: 'WEEKLY', nextDueDate: addDays(3) },
    { userId: user.id, name: 'Amaysim plan', category: 'UTILITIES', classification: 'FIXED', amount: 29.90, originalAmount: 29.90, currency: 'AUD', frequency: 'MONTHLY', nextDueDate: addDays(8) },
    { userId: user.id, name: 'Quarterly water', category: 'UTILITIES', classification: 'FIXED', amount: 118.43, originalAmount: 118.43, currency: 'AUD', frequency: 'QUARTERLY', nextDueDate: addDays(13) },
    { userId: user.id, name: 'Paused gym membership', category: 'HEALTH', classification: 'FIXED', amount: 19.95, originalAmount: 19.95, currency: 'AUD', frequency: 'WEEKLY', nextDueDate: addDays(1), enabled: false },
  ] });

  await prisma.savingsGoal.create({
    data: { userId: user.id, name: 'Emergency fund', target: 10000, current: 2500, monthly: 400 },
  });
  await prisma.debt.create({
    data: { userId: user.id, name: 'Fictional car loan', balance: 2841.73, annualRate: 6.4, minimumPayment: 83.62 },
  });

  console.log('Created fake demo data for demo@budgetbrain.local');
};

function addDays(days) { const date = sydneyDay(); date.setUTCDate(date.getUTCDate() + days); return date; }

main()
  .finally(() => prisma.$disconnect())
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
