import express from 'express';
import { env } from '../config/env.js';
import { checkAffordability, getFinanceSummary, getTransactionInsights } from '../controllers/financeController.js';
import { listTransactions, createTransaction, deleteTransaction, updateTransaction, importTransactions } from '../controllers/ledgerController.js';
import {
  confirmExtractedDocument, deleteDocumentPreview, listDocumentPreviews, quickAddPreview, uploadDocument,
} from '../controllers/documentController.js';
import { targetRoutes } from './targets.js';
import { planningRoutes } from './planning.js';
import { asyncHandler } from '../lib/errors.js';
import protect from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParamsSchema, transactionCreateSchema } from '../validation/schemas.js';

const router = express.Router();
router.use(protect);
router.use(planningRoutes);
router.use(targetRoutes);
router.get('/summary', asyncHandler(getFinanceSummary));
router.get('/insights', asyncHandler(getTransactionInsights));
router.post('/affordability', asyncHandler(checkAffordability));

router.get('/documents', asyncHandler(listDocumentPreviews));
router.post('/documents/upload', express.raw({
  type: ['image/png', 'image/jpeg', 'application/pdf', 'text/plain'],
  limit: Math.floor(env.MAX_UPLOAD_SIZE_MB * 1024 * 1024),
}), asyncHandler(uploadDocument));
router.post('/documents/quick-add', asyncHandler(quickAddPreview));
router.post('/documents/:id/confirm', validate(idParamsSchema, 'params'), asyncHandler(confirmExtractedDocument));
router.delete('/documents/:id', validate(idParamsSchema, 'params'), asyncHandler(deleteDocumentPreview));

router.get('/transactions', asyncHandler(listTransactions));
router.post('/transactions', validate(transactionCreateSchema), asyncHandler(createTransaction));
router.post('/transactions/import', express.text({ type: ['text/csv', 'text/plain'], limit: '256kb' }), asyncHandler(importTransactions));
router.patch('/transactions/:id', validate(idParamsSchema, 'params'), asyncHandler(updateTransaction));
router.delete('/transactions/:id', validate(idParamsSchema, 'params'), asyncHandler(deleteTransaction));

export default router;
