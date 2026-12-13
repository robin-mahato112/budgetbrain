import express from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/errors.js';
import protect from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  bankStatus, disconnectLinkedBank, listLinkedAccounts, startConsent, syncLinkedBank,
} from '../services/linkedBankService.js';

const router = express.Router();
const consent = z.object({ accepted: z.literal(true), manage: z.boolean().optional() }).strict();
const selection = z.object({ accountKey: z.string().regex(/^[0-9a-f]{64}$/).optional() }).strict();

router.use(protect);
router.get('/status', asyncHandler(async (req, res) => res.json(await bankStatus(req.user))));
router.post('/consent', validate(consent), asyncHandler(async (req, res) => {
  res.json(await startConsent(req.user, req.body.manage));
}));
router.get('/accounts', asyncHandler(async (req, res) => res.json(await listLinkedAccounts(req.user))));
router.post('/sync', validate(selection), asyncHandler(async (req, res) => {
  res.json(await syncLinkedBank(req.user, req.body.accountKey));
}));
router.delete('/disconnect', asyncHandler(async (req, res) => {
  await disconnectLinkedBank(req.user.id);
  res.status(204).end();
}));

export default router;
