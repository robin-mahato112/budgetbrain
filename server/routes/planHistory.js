import express from 'express';
import { z } from 'zod';
import { AppError, asyncHandler } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import protect from '../middleware/auth.js';

const querySchema = z.object({
  before: z.coerce.number().int().positive().max(2147483647).optional(),
}).strict();
const pageSize = 25;
const router = express.Router();

router.get('/', protect, asyncHandler(async (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) throw new AppError(400, 'INVALID_HISTORY_QUERY', 'Invalid history page.');
  const { before } = parsed.data;
  const rows = await prisma.planChange.findMany({
    where: { userId: req.user.id, ...(before ? { id: { lt: before } } : {}) },
    select: { id: true, entity: true, label: true, operation: true, changes: true, createdAt: true },
    take: pageSize + 1, orderBy: { id: 'desc' },
  });
  const entries = rows.slice(0, pageSize);
  res.set('Cache-Control', 'private, no-store').json({
    entries, nextCursor: rows.length > pageSize ? entries[pageSize - 1].id : null,
  });
}));
export default router;
