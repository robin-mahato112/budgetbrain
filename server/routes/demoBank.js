import express from 'express';
import { asyncHandler } from '../lib/errors.js';
import protect from '../middleware/auth.js';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { hasBasiqSandbox } from '../services/bankProviders/basiqSandboxProvider.js';
import { compareBalances, acceptBalance } from '../services/balanceReconciliationService.js';
import { connectBank, disconnectBank, getBalances, getDemoScenarios, getTransactions, syncAccounts } from '../services/bankSyncService.js';

const router = express.Router();
router.use(protect);

const comparisonSchema = z.object({ source: z.enum(['sample', 'basiq-sandbox']) }).strict();
const acceptSchema = comparisonSchema.extend({ revision: z.string().regex(/^[0-9a-f]{64}$/), confirmed: z.literal(true) });
router.get('/reconciliation/sources', (req, res) => res.json({ basiqSandbox: hasBasiqSandbox(req.user.id) }));
router.post('/reconciliation/preview', validate(comparisonSchema), asyncHandler(async (req, res) => {
  res.json(await compareBalances(req.user.id, req.body.source));
}));
router.post('/reconciliation/confirm', validate(acceptSchema), asyncHandler(async (req, res) => {
  res.json(await acceptBalance(req.user.id, req.body.source, req.body.revision));
}));

router.get('/scenarios', (req, res) => {
  res.json(getDemoScenarios());
});

router.post('/connect', asyncHandler(async (req, res) => {
  res.status(201).json(await connectBank(req.user.id, req.body?.scenario));
}));

router.post('/sync', asyncHandler(async (req, res) => {
  res.json(await syncAccounts(req.user.id, req.body?.scenario));
}));

router.get('/balances', asyncHandler(async (req, res) => {
  res.json(await getBalances(req.user.id));
}));

router.get('/transactions', asyncHandler(async (req, res) => {
  res.json(await getTransactions(req.user.id));
}));

router.delete('/disconnect', asyncHandler(async (req, res) => {
  res.json(await disconnectBank(req.user.id));
}));

export default router;
