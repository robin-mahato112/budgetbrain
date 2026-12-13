import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  clearMyData, deleteMyAccount, exportMyData, forgotPassword, getMe, getMyPreferences, login, logout, register,
  resendVerification, resetPassword, updateMyAccount, updateMyPreferences, verifyEmail,
} from '../controllers/authController.js';
import { asyncHandler } from '../lib/errors.js';
import protect from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  actionTokenSchema, loginSchema, passwordSchema, preferencesSchema, profileSchema, registerSchema,
  requestResetSchema, resetPasswordSchema,
} from '../validation/schemas.js';

const router = express.Router();
const mailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Please wait before requesting more email links.' },
});
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

router.post('/register', validate(registerSchema), asyncHandler(register));
router.post('/login', validate(loginSchema), asyncHandler(login));
router.post('/logout', protect, asyncHandler(logout));
router.post('/forgot-password', mailLimiter, validate(requestResetSchema), asyncHandler(forgotPassword));
router.post('/reset-password', validate(resetPasswordSchema), asyncHandler(resetPassword));
router.post('/resend-verification', protect, mailLimiter, asyncHandler(resendVerification));
router.post('/verify-email', validate(actionTokenSchema), asyncHandler(verifyEmail));
router.get('/me', protect, asyncHandler(getMe));
router.patch('/me', protect, validate(profileSchema), asyncHandler(updateMyAccount));
router.get('/preferences', protect, asyncHandler(getMyPreferences));
router.patch('/preferences', protect, validate(preferencesSchema), asyncHandler(updateMyPreferences));
router.get('/export', protect, asyncHandler(exportMyData));
router.delete('/data/:kind', protect, validate(passwordSchema), asyncHandler(clearMyData));
router.delete('/account', protect, validate(passwordSchema), asyncHandler(deleteMyAccount));

export default router;
