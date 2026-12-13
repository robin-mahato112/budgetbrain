import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { mailEnabled, requireMail, sendAccountLink, tokenHash } from '../services/accountMail.js';
import { disconnectLinkedBank } from '../services/linkedBankService.js';
import { preferencesFor } from '../services/preferences.js';

const publicUser = (user) => ({
  _id: user.id, name: user.name, email: user.email, role: user.role,
  emailVerified: Boolean(user.emailVerifiedAt),
  mailEnabled: mailEnabled(),
  preferences: preferencesFor(user),
});
const tokenFor = (user) => jwt.sign(
  { id: user.id, role: user.role, v: user.sessionVersion ?? 0 },
  env.JWT_SECRET,
  { expiresIn: env.JWT_EXPIRES_IN, algorithm: 'HS256' },
);
const invalidateSessions = {
  sessionVersion: { increment: 1 },
  resetTokenHash: null,
  resetExpiresAt: null,
};
const expiredLink = () => new AppError(400, 'EXPIRED_LINK', 'This link has expired or has already been used. Request a new link.');

async function checkPassword(req, password) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user || user.sessionVersion !== req.user.sessionVersion || !password || !await bcrypt.compare(password, user.passwordHash)) {
    throw new AppError(403, 'CURRENT_PASSWORD_REQUIRED', 'Enter the correct current password to continue.');
  }
  return user;
}

async function requestVerification(user, log) {
  if (!mailEnabled()) return false;
  try {
    return await sendAccountLink(user, 'verify');
  } catch {
    // The account was already created. Do not encourage duplicate sign-ups.
    log?.warn('Verification email could not be sent');
    return false;
  }
}

export async function register(req, res) {
  const { name, email, password } = req.body;
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new AppError(409, 'EMAIL_IN_USE', 'Email is already in use');
  const user = await prisma.user.create({
    data: { name, email, passwordHash: await bcrypt.hash(password, env.BCRYPT_ROUNDS) },
  });
  const verificationSent = await requestVerification(user, req.log);
  res.status(201).json({ ...publicUser(user), verificationSent, token: tokenFor(user) });
}

export async function login(req, res) {
  const { email, password } = req.body;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  res.json({ ...publicUser(user), token: tokenFor(user) });
}

export async function logout(req, res) {
  await prisma.user.updateMany({
    where: { id: req.user.id, sessionVersion: req.user.sessionVersion },
    data: { sessionVersion: { increment: 1 } },
  });
  res.status(204).end();
}

export async function getMe(req, res) {
  res.json(publicUser(req.user));
}

export async function forgotPassword(req, res) {
  requireMail();
  const user = await prisma.user.findUnique({
    where: { email: req.body.email },
    select: { id: true, email: true, sessionVersion: true, resetExpiresAt: true },
  });
  // Always return the same reply, without waiting for an external mail provider.
  // Suppress repeated requests for the first minute so a resend does not
  // immediately invalidate a link already in transit.
  if (user && !(user.resetExpiresAt > new Date(Date.now() + 29 * 60_000))) {
    sendAccountLink(user, 'reset').catch(() => req.log?.warn('Password reset email could not be sent'));
  }
  res.status(202).json({ message: 'If this email is registered, look for a reset link in your inbox. It expires in 30 minutes.' });
}

export async function resetPassword(req, res) {
  const passwordHash = await bcrypt.hash(req.body.password, env.BCRYPT_ROUNDS);
  // Match and consume in a single write so two concurrent requests cannot both succeed.
  const result = await prisma.user.updateMany({
    where: { resetTokenHash: tokenHash(req.body.token), resetExpiresAt: { gt: new Date() } },
    data: { passwordHash, ...invalidateSessions },
  });
  if (!result.count) throw expiredLink();
  res.json({ message: 'Your password was updated. Sign in with your new password.' });
}

export async function resendVerification(req, res) {
  if (req.user.emailVerifiedAt) return res.json({ message: 'Your email is already verified.' });
  const sent = await sendAccountLink(req.user, 'verify');
  if (!sent) throw new AppError(409, 'ACCOUNT_CHANGED', 'Reload your account before requesting a new link.');
  res.json({ message: 'Verification sent. The link expires in 24 hours.' });
}

export async function verifyEmail(req, res) {
  const result = await prisma.user.updateMany({
    where: { verifyTokenHash: tokenHash(req.body.token), verifyExpiresAt: { gt: new Date() } },
    data: { emailVerifiedAt: new Date(), verifyTokenHash: null, verifyExpiresAt: null },
  });
  if (!result.count) throw expiredLink();
  res.json({ message: 'Your email is verified.' });
}

export async function exportMyData(req, res) {
  const data = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: {
      id: true, name: true, email: true, createdAt: true, emailVerifiedAt: true,
      chats: {
        orderBy: { createdAt: 'asc' },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      },
      transactions: { select: {
        id: true, merchant: true, description: true, amount: true, type: true, category: true,
        occurredAt: true, createdAt: true, updatedAt: true, source: true,
      } },
      bankLink: { select: { balance: true, currency: true, createdAt: true, syncedAt: true, updatedAt: true } },
      documentPreviews: { where: { expiresAt: { gt: new Date() } } },
      plan: true, schedules: true, shifts: true,
      budgets: true, savingsGoals: true, debts: true, aiUsage: true,
    },
  });
  res.json({ exportedAt: new Date().toISOString(), data: { ...data, preferences: req.user.preferences } });
}

export async function clearMyData(req, res) {
  await checkPassword(req, req.body.password);
  const where = { userId: req.user.id };
  switch (req.params.kind) {
    case 'history':
      await prisma.chat.deleteMany({ where });
      break;
    case 'documents':
      await prisma.documentPreview.deleteMany({ where });
      break;
    case 'finance':
      await disconnectLinkedBank(where.userId);
      await prisma.$transaction([
        prisma.transaction.deleteMany({ where }),
        prisma.schedule.deleteMany({ where }),
        prisma.shift.deleteMany({ where }),
        prisma.plan.deleteMany({ where }),
        prisma.budget.deleteMany({ where }),
        prisma.savingsGoal.deleteMany({ where }),
        prisma.debt.deleteMany({ where }),
      ]);
      break;
    default:
      throw new AppError(400, 'UNKNOWN_DATA_TYPE', 'Choose finance, documents or history.');
  }
  res.status(204).end();
}

export async function deleteMyAccount(req, res) {
  await checkPassword(req, req.body.password);
  await disconnectLinkedBank(req.user.id);
  await prisma.user.delete({ where: { id: req.user.id } });
  res.json({ message: 'Account and associated data deleted' });
}

export async function updateMyAccount(req, res) {
  const { name, email, currentPassword, newPassword } = req.body;
  const emailChanged = Boolean(email && email !== req.user.email);
  const sensitive = Boolean(emailChanged || newPassword);
  if (sensitive) await checkPassword(req, currentPassword);
  const data = sensitive ? { ...invalidateSessions } : {};
  if (name) data.name = name;
  if (emailChanged) {
    Object.assign(data, { email, emailVerifiedAt: null, verifyTokenHash: null, verifyExpiresAt: null });
  }
  if (newPassword) data.passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  const updated = await prisma.user.update({
    where: { id: req.user.id, sessionVersion: req.user.sessionVersion },
    data,
  });
  const account = publicUser(updated);
  if (sensitive) account.token = tokenFor(updated);
  if (emailChanged) account.verificationSent = await requestVerification(updated, req.log);
  res.json(account);
}

export async function getMyPreferences(req, res) {
  res.json(req.user.preferences);
}

export async function updateMyPreferences(req, res) {
  const { currentPassword, ...changes } = req.body;
  const sensitive = 'allowAiFinancialSummary' in changes || 'includeUploadedDocumentsInAi' in changes;
  const user = sensitive ? await checkPassword(req, currentPassword) : req.user;
  if (changes.currency && changes.currency !== 'AUD' && await prisma.bankLink.findUnique({ where: { userId: req.user.id } })) {
    throw new AppError(409, 'BANK_CURRENCY', 'Disconnect your Australian bank before changing currency.');
  }
  const preferences = { ...preferencesFor(user), ...changes };
  // Reject a stale form instead of overwriting a concurrent privacy change.
  const result = await prisma.user.updateMany({
    where: { id: user.id, sessionVersion: user.sessionVersion, updatedAt: user.updatedAt },
    data: { preferences },
  });
  if (!result.count) throw new AppError(409, 'ACCOUNT_CHANGED', 'Your account changed. Refresh and try again.');
  res.json(preferences);
}
