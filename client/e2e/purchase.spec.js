import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const api = 'http://127.0.0.1:5001/api';
const password = 'FictionalPurchase123!';

test('preview a future purchase and log an actual purchase exactly once', async ({ page, request }) => {
  const email = 'purchase-' + randomUUID() + '@example.com';
  const registration = await request.post(api + '/auth/register', { data: { name: 'Purchase QA', email, password } });
  expect(registration.status()).toBe(201);
  const { token } = await registration.json();
  const headers = { Authorization: 'Bearer ' + token };
  const readState = async () => (await request.get(api + '/finance/financial-state', { headers })).json();
  const post = (path, data) => request.post(api + '/finance/' + path, { headers, data });
  try {
    const { window } = await readState();
    const today = window.from;
    const inDays = days => new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
    const setup = await post('onboarding', {
      currentBalance: 550, expectedIncome: 750, safetyBuffer: 50, incomeFrequency: 'WEEKLY', incomeVaries: true,
      lastPayday: inDays(-7), nextPayday: inDays(7), paydayConfirmed: true,
      bills: [{ name: 'Room rent', category: 'HOUSING', amount: 200, frequency: 'WEEKLY', nextDueDate: inDays(2) }],
    });
    expect(setup.ok()).toBe(true);
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'I understand and want to continue' }).click();
    await page.goto('/');
    await page.getByLabel('Purchase amount').fill('12.35');
    await page.getByLabel(/Purchase date/).fill(inDays(2));
    await page.getByRole('button', { name: 'Check purchase' }).click();
    await expect(page.getByText(/Projection for/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log this purchase' })).toHaveCount(0);
    expect((await readState()).availableBalanceCents).toBe(55000);
    await page.getByLabel(/Purchase date/).fill('');
    await page.getByRole('button', { name: 'Check purchase' }).click();
    await page.getByLabel('Deduct this purchase from my entered balance').check();
    await page.getByRole('button', { name: 'Log this purchase' }).click();
    await expect(page.getByText('Purchase logged and deducted from your entered balance.')).toBeVisible();
    await expect(page.locator('.money-mode-hero')).toContainText('287.65');

    const purchase = { amount: 1.23, description: 'Bus fare', date: today };
    const projection = await (await post('affordability', purchase)).json();
    const entry = { ...purchase, previewRevision: projection.previewRevision, requestId: randomUUID(), deductFromBalance: false };
    const log = data => post('affordability/log', data);
    expect((await log(entry)).status()).toBe(201);
    expect((await log(entry)).status()).toBe(200);
    expect((await log({ ...entry, amount: 22 })).status()).toBe(409);
    expect((await readState()).availableBalanceCents).toBe(53765);
    const deduction = { ...entry, requestId: randomUUID(), deductFromBalance: true };
    const concurrent = await Promise.all([log(deduction), log(deduction)]);
    expect(concurrent.map(response => response.status()).sort()).toEqual([200, 201]);
    expect((await readState()).availableBalanceCents).toBe(53642);
    expect((await log({ ...deduction, requestId: randomUUID() })).status()).toBe(409);
    expect((await log({ ...deduction, requestId: randomUUID(), date: inDays(1) })).status()).toBe(400);
    const { transactionId } = await concurrent[0].json();
    const remove = await request.delete(api + '/finance/transactions/' + transactionId, { headers });
    expect(remove.status()).toBe(204);
    expect((await log(deduction)).status()).toBe(200);
    expect((await readState()).availableBalanceCents).toBe(53642);
    const ledger = await (await request.get(api + '/finance/transactions', { headers })).json();
    expect(ledger.some(row => row.id === transactionId)).toBe(false);
  } finally {
    expect((await request.delete(api + '/auth/account', { headers, data: { password } })).ok()).toBe(true);
  }
});
