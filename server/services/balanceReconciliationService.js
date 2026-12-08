import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { withLockedPlan } from '../lib/withLockedPlan.js';
import { AppError } from '../lib/errors.js';
import { toCents, fromCents } from '../lib/money.js';
import { readBasiqSandbox } from './bankProviders/basiqSandboxProvider.js';

async function sampleSnapshot(userId, db) {
  const row = await db.transaction.findFirst({
    where: { userId, source: 'demo_balance', deletedAt: null },
    select: { id: true, amount: true, currency: true, createdAt: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  if (!row) throw new AppError(404, 'MISSING_SAMPLE', 'Load a fictional scenario first, then compare balances.');
  if (row.currency !== 'AUD') throw new AppError(422, 'UNSUPPORTED_SAMPLE', 'Load a fictional AUD account before comparing.');
  return { id: row.id, cents: toCents(row.amount), observedAt: row.createdAt };
}

async function comparison(userId, source, db = prisma, remoteSnapshot = null) {
  const [plan, snapshot] = await Promise.all([
    db.user.findUnique({
      where: { id: userId }, select: { currentBalance: true, baseCurrency: true, balanceUpdatedAt: true, updatedAt: true },
    }),
    source === 'sample' ? sampleSnapshot(userId, db) : remoteSnapshot || readBasiqSandbox(userId),
  ]);
  if (!plan || plan.baseCurrency !== 'AUD') throw new AppError(422, 'UNSUPPORTED_PLAN', 'An AUD plan is required to compare balances.');
  const recorded = snapshot.observedAt.getTime();
  if (recorded > Date.now() + 60000 || recorded < Date.now() - 72 * 3600000) {
    throw new AppError(409, 'SOURCE_TOO_OLD', 'This source snapshot is out of date. Refresh the sample or sandbox account before comparing.');
  }
  const manualCents = plan.currentBalance === null ? null : toCents(plan.currentBalance);
  const revision = createHmac('sha256', env.JWT_SECRET).update(JSON.stringify([
    'balance-comparison-v1', userId, source, plan.updatedAt.toISOString(), manualCents, snapshot.id, recorded, snapshot.cents,
  ])).digest('hex');
  return { plan, snapshot, preview: { source, currency: 'AUD', revision, manualCents, observedAt: snapshot.observedAt,
    manualUpdatedAt: plan.balanceUpdatedAt, sourceCents: snapshot.cents,
    differenceCents: manualCents === null ? null : snapshot.cents - manualCents } };
}

export async function compareBalances(userId, source) {
  return (await comparison(userId, source)).preview;
}

export async function acceptBalance(userId, source, revision) {
  // Read the external source before opening the database transaction.
  const remote = source === 'basiq-sandbox' ? await readBasiqSandbox(userId) : null;
  return withLockedPlan(userId, async tx => {
    if (source === 'sample') {
      await tx.$queryRaw`SELECT "id" FROM "Transaction"
        WHERE "userId" = ${userId}::uuid AND "source" = 'demo_balance' AND "deletedAt" IS NULL FOR UPDATE`;
    }
    const { plan, snapshot, preview } = await comparison(userId, source, tx, remote);
    if (revision !== preview.revision) {
      throw new AppError(409, 'COMPARISON_CHANGED', 'The source or your plan changed. Compare balances again.');
    }
    await tx.user.update({
      where: { id: userId },
      data: {
        currentBalance: fromCents(snapshot.cents),
        balanceUpdatedAt: snapshot.observedAt,
        updatedAt: new Date(Math.max(Date.now(), plan.updatedAt.getTime() + 1)),
      },
    });
    return { saved: true, balanceCents: snapshot.cents, observedAt: snapshot.observedAt };
  });
}
