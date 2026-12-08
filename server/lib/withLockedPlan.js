import { prisma } from './prisma.js';

// Serialize source changes and balance confirmations for this account, including the first sample load.
export function withLockedPlan(userId, operation) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE`;
    return operation(tx);
  });
}
