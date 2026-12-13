import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  },
}));

vi.mock('../lib/prisma.js', () => ({ prisma: prismaMock }));

const { createApp } = await import('../app.js');
const { env } = await import('../config/env.js');
const { tokenHash } = await import('../services/accountMail.js');

const user = {
  id: '3da104e7-75c7-4d9f-8b16-b2e129cd92db',
  name: 'Sample',
  email: 'sample@example.com',
  sessionVersion: 0,
  role: 'USER',
  updatedAt: new Date(),
};
const bearer = 'Bearer ' + jwt.sign({ id: user.id, v: user.sessionVersion }, process.env.JWT_SECRET);
const currentConfig = { ...env };
afterEach(() => {
  Object.assign(env, currentConfig);
  vi.unstubAllGlobals();
});

describe('auth API', () => {
  beforeEach(() => {
    // The suite never sends real email, even if a local .env contains a key.
    env.RESEND_API_KEY = '';
    env.MAIL_FROM = '';
    vi.stubGlobal('fetch', vi.fn());
    prismaMock.user.findUnique.mockReset();
    prismaMock.user.updateMany.mockReset().mockResolvedValue({ count: 1 });
    prismaMock.user.create.mockReset();
    prismaMock.user.update.mockReset();
  });

  it('registers a valid user and hashes the password', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation(async ({ data }) => ({
      id: '3da104e7-75c7-4d9f-8b16-b2e129cd92db',
      role: 'USER',
      ...data,
    }));

    const response = await request(createApp()).post('/api/auth/register').send({
      name: 'Test User',
      email: 'TEST@example.com',
      password: 'Password123',
    });

    expect(response.status).toBe(201);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.preferences.allowAiFinancialSummary).toBe(false);
    expect(response.body.verificationSent).toBe(false);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(response.body).not.toHaveProperty('passwordHash');
    const createData = prismaMock.user.create.mock.calls[0][0].data;
    expect(createData.email).toBe('test@example.com');
    expect(await bcrypt.compare('Password123', createData.passwordHash)).toBe(true);
  });

  it('rejects invalid registration input', async () => {
    const response = await request(createApp()).post('/api/auth/register').send({
      name: 'A',
      email: 'invalid',
      password: 'short',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('logs in with valid credentials', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: '3da104e7-75c7-4d9f-8b16-b2e129cd92db',
      name: 'Test User',
      email: 'test@example.com',
      role: 'USER',
      passwordHash: await bcrypt.hash('Password123', 4),
    });
    const response = await request(createApp()).post('/api/auth/login').send({
      email: 'test@example.com',
      password: 'Password123',
    });
    expect(response.status).toBe(200);
    expect(response.body.token).toBeTruthy();
  });

  it('requires current password for sensitive account updates', async () => {
    const user = {
      id: '3da104e7-75c7-4d9f-8b16-b2e129cd92db',
      name: 'Test User',
      email: 'test@example.com',
      role: 'USER',
      passwordHash: await bcrypt.hash('Password123', 4),
    };
    prismaMock.user.findUnique.mockResolvedValue(user);
    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET);

    const response = await request(createApp())
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new@example.com', currentPassword: 'wrong' });

    expect(response.status).toBe(403);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('saves privacy and AI consent settings with password verification', async () => {
    const user = {
      id: '3da104e7-75c7-4d9f-8b16-b2e129cd92db',
      name: 'Test User',
      email: 'test@example.com',
      role: 'USER',
      passwordHash: await bcrypt.hash('Password123', 4),
    };
    prismaMock.user.findUnique.mockResolvedValue(user);
    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET);

    const response = await request(createApp())
      .patch('/api/auth/preferences')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Password123', allowAiFinancialSummary: false, includeUploadedDocumentsInAi: false });

    expect(response.status).toBe(200);
    expect(response.body.allowAiFinancialSummary).toBe(false);
    expect(response.body.includeUploadedDocumentsInAi).toBe(false);
    const { preferences } = prismaMock.user.updateMany.mock.calls[0][0].data;
    expect(preferences.allowAiFinancialSummary).toBe(false);
    expect(preferences).not.toHaveProperty('currentPassword');
  });

  it('persists ordinary preferences without requesting credentials or losing prior opt-out', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...user, preferences: { allowAiFinancialSummary: false } });
    const patch = { paydayReminder: false, defaultPayday: 'Thursday', timezone: 'Pacific/Auckland' };
    const result = await request(createApp()).patch('/api/auth/preferences').set('Authorization', bearer).send(patch);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ ...patch, allowAiFinancialSummary: false });
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
      where: { id: user.id, sessionVersion: 0, updatedAt: user.updatedAt },
      data: { preferences: result.body },
    });
  });

  it('rejects invalid preference fields, time zones and stale updates', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const update = (data) => request(createApp()).patch('/api/auth/preferences').set('Authorization', bearer).send(data);
    await update({ timezone: 'Not/AZone' }).expect(400);
    await update({ role: 'ADMIN' }).expect(400);
    await update({ allowAiFinancialSummary: 'false' }).expect(400);
    await update({ includeUploadedDocumentsInAi: true }).expect(400);
    await update({ allowAiFinancialSummary: true }).expect(403);
    expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
    prismaMock.user.updateMany.mockResolvedValueOnce({ count: 0 });
    await update({ lowSafeAlert: false }).expect(409);
  });

  it('invalidates previous session versions on logout', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    await request(createApp()).post('/api/auth/logout').set('Authorization', bearer).expect(204);
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
      where: { id: user.id, sessionVersion: 0 }, data: { sessionVersion: { increment: 1 } },
    });
    prismaMock.user.findUnique.mockResolvedValue({ ...user, sessionVersion: 1 });
    await request(createApp()).get('/api/auth/me').set('Authorization', bearer).expect(401);
  });

  it('fails clearly without a configured provider and never exposes a recovery link', async () => {
    const app = createApp();
    await request(app).post('/api/auth/forgot-password').send({ email: user.email }).expect(503);
    expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('sends a fragment link, stores only its digest and consumes it atomically', async () => {
    Object.assign(env, { RESEND_API_KEY: 'test-key', MAIL_FROM: 'test@example.com' });
    globalThis.fetch.mockResolvedValue({ ok: true });
    prismaMock.user.findUnique.mockResolvedValue(user);
    const response = await request(createApp()).post('/api/auth/resend-verification').set('Authorization', bearer).expect(200);
    const payload = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    const link = new URL(payload.text.split('\n\n')[1]);
    expect(link.origin).toBe(env.CLIENT_URL);
    expect(link.pathname).toBe('/verify-email');
    expect(link.search).toBe('');
    const token = new URLSearchParams(link.hash.slice(1)).get('token');
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(response.text).not.toContain(token);
    const { data } = prismaMock.user.updateMany.mock.calls[0][0];
    expect(data.verifyTokenHash).toBe(tokenHash(token));
    expect(data.verifyExpiresAt.getTime()).toBeGreaterThan(Date.now());
    await request(createApp()).post('/api/auth/verify-email').send({ token }).expect(200);
    expect(prismaMock.user.updateMany).toHaveBeenLastCalledWith({
      where: { verifyTokenHash: tokenHash(token), verifyExpiresAt: { gt: expect.any(Date) } },
      data: { verifyTokenHash: null, verifyExpiresAt: null, emailVerifiedAt: expect.any(Date) },
    });
    prismaMock.user.updateMany.mockResolvedValueOnce({ count: 0 });
    await request(createApp()).post('/api/auth/verify-email').send({ token }).expect(400);
  });

  it('returns the same reset acknowledgement for both email states and revokes all sessions on reset', async () => {
    Object.assign(env, { RESEND_API_KEY: 'test-key', MAIL_FROM: 'test@example.com' });
    globalThis.fetch.mockResolvedValue({ ok: true });
    const app = createApp();
    prismaMock.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(user);
    const requestReset = () => request(app).post('/api/auth/forgot-password').send({ email: user.email }).expect(202);
    const missing = await requestReset();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    const found = await requestReset();
    expect(found.body).toEqual(missing.body);
    const link = new URL(JSON.parse(globalThis.fetch.mock.calls[0][1].body).text.split('\n\n')[1]);
    expect(link.pathname).toBe('/reset-password');
    const token = new URLSearchParams(link.hash.slice(1)).get('token');
    expect(prismaMock.user.updateMany.mock.calls[0][0].data.resetTokenHash).toBe(tokenHash(token));
    await request(app).post('/api/auth/reset-password').send({ token, password: 'short' }).expect(400);
    await request(app).post('/api/auth/reset-password').send({ token, password: 'Example123' }).expect(200);
    const { where, data } = prismaMock.user.updateMany.mock.calls[1][0];
    expect(where).toEqual({ resetTokenHash: tokenHash(token), resetExpiresAt: { gt: expect.any(Date) } });
    expect(data).toMatchObject({ resetTokenHash: null, resetExpiresAt: null, sessionVersion: { increment: 1 } });
    expect(await bcrypt.compare('Example123', data.passwordHash)).toBe(true);
  });
});
