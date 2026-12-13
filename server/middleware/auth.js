import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { preferencesFor } from '../services/preferences.js';

const protect = asyncHandler(async (req, res, next) => {
  const [scheme, token] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new AppError(401, 'AUTH_REQUIRED', 'Authentication is required');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'The access token is invalid or expired');
  }
  if (typeof payload?.id !== 'string') throw new AppError(401, 'INVALID_TOKEN', 'Invalid session');
  const user = await prisma.user.findUnique({
    where: { id: payload.id },
    select: { id: true, name: true, email: true, role: true, emailVerifiedAt: true, sessionVersion: true, preferences: true, updatedAt: true },
  });
  if (!user) throw new AppError(401, 'USER_NOT_FOUND', 'The account no longer exists');
  if ((payload.v ?? 0) !== (user.sessionVersion ?? 0)) {
    throw new AppError(401, 'INVALID_TOKEN', 'This session has ended. Please sign in again.');
  }

  req.user = { ...user, preferences: preferencesFor(user) };
  req.log = req.log?.child({ userId: user.id }) || req.log;
  res.setHeader('Cache-Control', 'no-store');
  next();
});

export default protect;
