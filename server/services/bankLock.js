import { prisma } from '../lib/prisma.js';

// Serialize competing demo and live account changes for this user only.
// The lock is released automatically on commit or rollback.
export function withBankLock(userId, fn) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${userId}::text, 0))`;
    return fn(tx);
  });
}
