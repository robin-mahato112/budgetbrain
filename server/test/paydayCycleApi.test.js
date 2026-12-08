import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sydneyDay } from '../services/scheduleService.js';

const userId = '3da104e7-75c7-4d9f-8b16-b2e129cd92db';
const db = vi.hoisted(() => ({ user: { findUnique: vi.fn(), updateMany: vi.fn() }, protectedCost: { createMany: vi.fn() }, $transaction: vi.fn() }));
vi.mock('../lib/prisma.js', () => ({ prisma: db }));
const { createApp } = await import('../app.js');
const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);
const dateIn = days => new Date(sydneyDay().getTime() + days * 86400000).toISOString().slice(0, 10);
const revision = '2026-10-01T01:00:00.000Z';
const onboarding = () => ({ currentBalance: 684.37, expectedIncome: 784.65, safetyBuffer: 78.46, incomeFrequency: 'WEEKLY', incomeVaries: true,
  lastPayday: dateIn(-7), nextPayday: dateIn(7), paydayConfirmed: true,
  bills: [{ name: 'Room rent', amount: 278.65, category: 'HOUSING', frequency: 'WEEKLY', nextDueDate: dateIn(1) }] });
const checkin = () => ({ currentBalance: 903.28, actualIncome: 612.37, receivedDate: dateIn(0), nextPayday: dateIn(7), paydayConfirmed: true, planRevision: revision });
const post = (path, body) => request(createApp()).post('/api/finance/' + path).set('Authorization', 'Bearer ' + token).send(body);

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(operation => operation(db));
  db.user.findUnique.mockResolvedValue({ id: userId, updatedAt: new Date(revision), nextPayday: sydneyDay(), lastPayday: new Date(dateIn(-7)), incomeVaries: true, expectedIncome: 784.65 });
  db.user.updateMany.mockResolvedValue({ count: 1 });
  db.protectedCost.createMany.mockResolvedValue({ count: 1 });
});

describe('guided plan writes', () => {
  it.each(['onboarding', 'payday/check-in', 'payday/suggestion'])('requires auth for %s', async path => {
    expect((await request(createApp()).post('/api/finance/' + path).send({})).status).toBe(401);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('atomically claims an empty plan and scopes every bill to the authenticated user', async () => {
    expect((await post('onboarding', onboarding())).status).toBe(201);
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(db.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: userId, onboardingCompletedAt: null, currentBalance: null, nextPayday: null } }));
    expect(db.protectedCost.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId, name: 'Room rent', frequency: 'WEEKLY' })] });
  });
  it('rejects retries without creating duplicate bills', async () => {
    db.user.updateMany.mockResolvedValue({ count: 0 });
    expect((await post('onboarding', onboarding())).status).toBe(409);
    expect(db.protectedCost.createMany).not.toHaveBeenCalled();
  });
  it('requires an explicit declaration for zero bills and rejects contradictory onboarding data', async () => {
    expect((await post('onboarding', { ...onboarding(), noEssentialsConfirmed: true })).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect((await post('onboarding', { ...onboarding(), bills: [] })).status).toBe(201);
    expect(db.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ noEssentialsConfirmed: false }) }));
    expect((await post('onboarding', { ...onboarding(), bills: [], noEssentialsConfirmed: true })).status).toBe(201);
    expect(db.user.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: userId, protectedCosts: expect.any(Object) }), data: { noEssentialsConfirmed: true },
    }));
    expect(db.protectedCost.createMany).not.toHaveBeenCalled();
  });
  it('rejects owner injection, fractional cents and a missing confirmation', async () => {
    for (const body of [{ ...onboarding(), userId: 'someone-else' }, { ...onboarding(), currentBalance: 12.001 }, { ...onboarding(), paydayConfirmed: false }]) {
      expect((await post('onboarding', body)).status).toBe(400);
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('checks the revision and writes the reconciled balance without double-crediting pay', async () => {
    expect((await post('payday/check-in', checkin())).status).toBe(200);
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { id: userId } });
    expect(db.user.updateMany).toHaveBeenCalledWith({ where: { id: userId, updatedAt: new Date(revision) }, data: expect.objectContaining({ currentBalance: 903.28, expectedIncome: 612.37, lastActualIncome: 612.37 }) });
  });
  it('rejects stale tabs before writing', async () => {
    expect((await post('payday/check-in', { ...checkin(), planRevision: '2026-09-01T00:00:00.000Z' })).status).toBe(409);
    expect(db.user.updateMany).not.toHaveBeenCalled();
  });
  it('rejects a concurrent update that wins after the revision read', async () => {
    db.user.updateMany.mockResolvedValue({ count: 0 });
    expect((await post('payday/check-in', checkin())).status).toBe(409);
  });
  it('rejects future receipts and same-day next payday', async () => {
    expect((await post('payday/check-in', { ...checkin(), receivedDate: dateIn(1) })).status).toBe(400);
    expect((await post('payday/check-in', { ...checkin(), nextPayday: dateIn(0) })).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
