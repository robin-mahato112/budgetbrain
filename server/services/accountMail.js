import { createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

const actions = {
  reset: { path: '/reset-password', title: 'Reset your BudgetBrain password', lifetime: 30 },
  verify: { path: '/verify-email', title: 'Verify your BudgetBrain email', lifetime: 60 * 24 },
};

export const mailEnabled = () => Boolean(env.RESEND_API_KEY && env.MAIL_FROM);
export const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

export function requireMail() {
  if (!mailEnabled()) {
    throw new AppError(503, 'EMAIL_UNAVAILABLE', 'Email delivery is unavailable. Please contact the site operator.');
  }
}

async function deliver({ to, subject, text }) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) throw new AppError(502, 'EMAIL_DELIVERY_FAILED', 'Unable to send the email. Try again later.');
}

// A link replaces earlier links for this account and action. Only its digest
// reaches the database. The URL fragment keeps tokens out of server access logs.
export async function sendAccountLink(user, action, send = deliver) {
  requireMail();
  const { path, title, lifetime } = actions[action];
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + lifetime * 60_000);
  const hashField = action + 'TokenHash';
  const expiryField = action + 'ExpiresAt';
  const where = { id: user.id, email: user.email, sessionVersion: user.sessionVersion };
  if (action === 'verify') where.emailVerifiedAt = null;
  const updated = await prisma.user.updateMany({
    where,
    data: { [hashField]: tokenHash(token), [expiryField]: expiresAt },
  });
  if (!updated.count) return false;
  const link = new URL(path, env.CLIENT_URL);
  link.hash = 'token=' + token;
  try {
    await send({
      to: user.email,
      subject: title,
      text: [
        title, link.href,
        `This link expires in ${lifetime === 30 ? '30 minutes' : '24 hours'} and works once.`,
        'If you did not request this email, you can ignore it.',
      ].join('\n\n'),
    });
    return true;
  } catch {
    await prisma.user.updateMany({
      where: { id: user.id, [hashField]: tokenHash(token) },
      data: { [hashField]: null, [expiryField]: null },
    });
    throw new AppError(502, 'EMAIL_DELIVERY_FAILED', 'Unable to send the email. Try again later.');
  }
}
