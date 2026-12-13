import { addDays, localDate } from '../services/calendar.js';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../lib/errors.js';

const userId = '3da104e7-75c7-4d9f-8b16-b2e129cd92db';
const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  plan: { findUnique: vi.fn().mockResolvedValue(null) },
  schedule: { findMany: vi.fn().mockResolvedValue([]) },
  shift: { findMany: vi.fn().mockResolvedValue([]) },
  bankLink: { findUnique: vi.fn().mockResolvedValue(null) },
  transaction: { findMany: vi.fn() },
  chat: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  message: { createMany: vi.fn() },
  aiUsage: { findMany: vi.fn() },
  budget: { findMany: vi.fn().mockResolvedValue([]) },
  debt: { findMany: vi.fn() },
  savingsGoal: { findMany: vi.fn() },
  $transaction: vi.fn(),
}));
const usageMock = vi.hoisted(() => ({
  reserveAiRequest: vi.fn(),
  recordAiTokens: vi.fn(),
  getAiUsage: vi.fn(),
}));
const groqCreate = vi.hoisted(() => vi.fn());

vi.mock('../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../services/usageService.js', () => usageMock);
vi.mock('groq-sdk', () => ({
  default: class {
    chat = { completions: { create: groqCreate } };
  },
}));

const { createApp } = await import('../app.js');
const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);

describe('chat API', () => {
  beforeEach(() => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.GROQ_MODEL = 'llama-3.1-8b-instant';
    prismaMock.user.findUnique.mockResolvedValue({ id: userId, name: 'Test', email: 'test@example.com', role: 'USER', preferences: { allowAiFinancialSummary: true } });
    prismaMock.transaction.findMany.mockReset();
    prismaMock.transaction.findMany.mockResolvedValueOnce([
      { merchant: 'Cafe', category: 'Dining', amount: 120, type: 'EXPENSE', source: 'csv', occurredAt: new Date() },
      { merchant: 'Salary', category: 'Income', amount: 4000, type: 'INCOME', source: 'csv', occurredAt: new Date() },
    ]).mockResolvedValueOnce([]);
    prismaMock.debt.findMany.mockResolvedValue([{ name: 'Credit card', balance: 1200, annualRate: 19.99, minimumPayment: 120 }]);
    prismaMock.savingsGoal.findMany.mockResolvedValue([{ name: 'Emergency fund', current: 500 }]);
    prismaMock.$transaction.mockImplementation((callback) => callback(prismaMock));
    prismaMock.chat.create.mockResolvedValue({ id: '03f40f29-0581-46ac-b88b-39cc2d70c906', title: 'Help me budget' });
    prismaMock.message.createMany.mockResolvedValue({ count: 2 });
    usageMock.reserveAiRequest.mockResolvedValue();
    usageMock.recordAiTokens.mockResolvedValue();
    usageMock.getAiUsage.mockResolvedValue({ daily: { used: 1, limit: 2 }, monthly: { used: 1, limit: 3 } });
    groqCreate.mockReset();
    groqCreate.mockResolvedValue({
      choices: [{ message: { content: 'Create a simple spending plan.' } }],
      usage: { prompt_tokens: 10, completion_tokens: 8 },
    });
  });

  it.each(['chat', 'monthly-diagnosis', 'action-plan', 'explain-safe-to-spend', 'explain-purchase'])('enforces AI opt-out before usage or provider calls for %s', async (endpoint) => {
    prismaMock.user.findUnique.mockResolvedValueOnce({ id: userId, preferences: { allowAiFinancialSummary: false } });
    const response = await request(createApp()).post('/api/ai/' + endpoint)
      .set('Authorization', 'Bearer ' + token).send({ message: 'Explain my budget' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('AI_OPT_OUT');
    expect(usageMock.reserveAiRequest).not.toHaveBeenCalled();
    expect(groqCreate).not.toHaveBeenCalled();
  });

  const explainPurchase = (body) => request(createApp()).post('/api/ai/explain-purchase')
    .set('Authorization', 'Bearer ' + token).send(body);

  function mockPurchasePlan(balance = 900) {
    const today = localDate(new Date(), 'Australia/Sydney');
    prismaMock.transaction.findMany.mockReset().mockResolvedValue([]);
    prismaMock.plan.findUnique.mockResolvedValueOnce({
      balance, balanceAt: new Date(), nextPayday: new Date(addDays(today, 5)),
      payAmount: 1400, confidence: 'confirmed', frequency: 'fortnightly',
    });
    prismaMock.schedule.findMany.mockResolvedValueOnce([{
      name: 'Private landlord', category: 'Housing', date: new Date(addDays(today, 1)),
      amount: 300, essential: true, confirmed: true, frequency: 'one-time', type: 'expense',
    }]);
  }

  it('uses the current account plan and omits names and labels from purchase explanations', async () => {
    mockPurchasePlan();
    const check = await request(createApp()).post('/api/finance/affordability')
      .set('Authorization', 'Bearer ' + token)
      .send({ amount: '650', description: 'Phone upgrade', category: 'Secret Category' }).expect(200);
    expect(check.body).toMatchObject({ affordable: false, recoveryGap: 50, safeToSpendBefore: 600, shortfallBefore: 0 });
    expect(groqCreate).not.toHaveBeenCalled();
    mockPurchasePlan();
    const response = await explainPurchase({ amount: 650, revision: check.body.revision }).expect(200);
    expect(response.body.explanation).toBe('Create a simple spending plan.');
    expect(usageMock.reserveAiRequest).toHaveBeenCalledWith(userId);
    expect(usageMock.recordAiTokens).toHaveBeenCalledOnce();
    expect(prismaMock.plan.findUnique.mock.calls[1][0].where.userId).toBe(userId);
    const { messages } = groqCreate.mock.calls[0][0];
    expect(JSON.parse(messages[1].content)).toMatchObject({
      currency: 'AUD', balance: 900, protectedEssentials: 300, safeToSpendBefore: 600,
      purchase: 650, affordable: false, shortfallBefore: 0, shortfallAfter: 50, safeToSpendAfter: 0,
    });
    expect(JSON.stringify(messages)).not.toMatch(/Private landlord|Phone upgrade|Secret Category|test@example.com|Credit card/i);
  });

  it('requires a positive numeric amount and rejects supplied calculations and labels', async () => {
    for (const body of [{}, { amount: true }, { amount: '10' }, { amount: 0 }, { amount: 0.005 },
      { amount: 1, affordable: true }, { amount: 1, category: 'Shopping' }]) {
      await explainPurchase(body).expect(400);
    }
    expect(prismaMock.plan.findUnique).not.toHaveBeenCalled();
    expect(usageMock.reserveAiRequest).not.toHaveBeenCalled();
    expect(groqCreate).not.toHaveBeenCalled();
  });

  it('refuses missing and stale plans before reserving usage', async () => {
    await explainPurchase({ amount: 650 }).expect(409);
    mockPurchasePlan();
    const { body } = await request(createApp()).post('/api/finance/affordability')
      .set('Authorization', 'Bearer ' + token).send({ amount: 650 }).expect(200);
    mockPurchasePlan(1100);
    const changed = await explainPurchase({ amount: 650, revision: body.revision }).expect(409);
    expect(changed.body.error.code).toBe('PURCHASE_CHANGED');
    expect(usageMock.reserveAiRequest).not.toHaveBeenCalled();
    expect(groqCreate).not.toHaveBeenCalled();
  });

  it('enforces purchase explanation limits and handles an unavailable provider', async () => {
    mockPurchasePlan();
    usageMock.reserveAiRequest.mockRejectedValueOnce(new AppError(429, 'AI_USAGE_LIMIT', 'Daily limit reached'));
    await explainPurchase({ amount: 10 }).expect(429);
    expect(groqCreate).not.toHaveBeenCalled();
    mockPurchasePlan();
    groqCreate.mockRejectedValueOnce(new Error('Sensitive provider error'));
    const failure = await explainPurchase({ amount: 10 }).expect(502);
    expect(failure.body.error.code).toBe('AI_PROVIDER_ERROR');
    expect(JSON.stringify(failure.body)).not.toContain('Sensitive provider error');
  });

  it('creates a persisted AI conversation', async () => {
    const response = await request(createApp())
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Help me budget' });

    expect(response.status).toBe(200);
    expect(response.body.reply).toContain('spending plan');
    expect(usageMock.reserveAiRequest).toHaveBeenCalledWith(userId);
    expect(prismaMock.message.createMany).toHaveBeenCalled();
    expect(prismaMock.transaction.findMany.mock.calls[0][0].where.userId).toBe(userId);
    const sentMessages = groqCreate.mock.calls[0][0].messages;
    expect(sentMessages[1].content).toContain('User financial context');
    expect(sentMessages[1].content).toContain('Dining');
    expect(sentMessages[1].content).not.toContain('test@example.com');
    expect(JSON.stringify(response.body)).not.toContain('test-groq-key');
  });

  it('fails gracefully when GROQ_API_KEY is missing', async () => {
    delete process.env.GROQ_API_KEY;
    const response = await request(createApp())
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Help me budget' });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('AI_NOT_CONFIGURED');
    expect(response.body.message).toContain('GROQ_API_KEY');
    expect(response.body.message).not.toContain('test-groq-key');
    expect(usageMock.reserveAiRequest).not.toHaveBeenCalled();
    expect(groqCreate).not.toHaveBeenCalled();
  });

  it('returns 429 when the AI usage limit is reached', async () => {
    usageMock.reserveAiRequest.mockRejectedValue(new AppError(429, 'AI_USAGE_LIMIT', 'Your daily AI request limit has been reached'));
    const response = await request(createApp())
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Another question' });

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('AI_USAGE_LIMIT');
    expect(groqCreate).not.toHaveBeenCalled();
  });

  it('generates a monthly summary from user-scoped financial context', async () => {
    const response = await request(createApp())
      .post('/api/ai/monthly-diagnosis')
      .set('Authorization', `Bearer ${token}`)
      .send();

    expect(response.status).toBe(200);
    expect(response.body.reply).toBeUndefined();
    expect(response.body.summary).toContain('spending plan');
    expect(prismaMock.transaction.findMany.mock.calls[0][0].where.userId).toBe(userId);
    const contextMessage = groqCreate.mock.calls[0][0].messages[1].content;
    expect(contextMessage).toContain('Imported transaction count');
    expect(contextMessage).not.toContain('test@example.com');
  });

  it('generates an action plan through the backend AI endpoint', async () => {
    const response = await request(createApp())
      .post('/api/ai/action-plan')
      .set('Authorization', `Bearer ${token}`)
      .send();

    expect(response.status).toBe(200);
    expect(response.body.plan).toContain('spending plan');
    expect(JSON.stringify(response.body)).not.toContain('test-groq-key');
  });
});
