import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('compare, keep and explicitly adopt a fictional account balance', async ({ page, request }) => {
  const api = 'http://127.0.0.1:5001/api';
  const password = 'FictionalTest123!';
  const registered = await request.post(api + '/auth/register', { data: {
    name: 'Fictional sample tester', email: 'qa-' + randomUUID() + '@example.com', password,
  } });
  expect(registered.status()).toBe(201);
  const { token } = await registered.json();
  const headers = { Authorization: 'Bearer ' + token };
  try {
    const nextPayday = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10);
    const setup = await request.put(api + '/finance/payday', { headers, data: {
      currentBalance: 920.15, nextPayday, paydayConfirmed: true, expectedIncome: 1150.37,
      incomeFrequency: 'FORTNIGHTLY', safetyBuffer: 100, holidayPaydayRule: 'SAME_DATE',
    } });
    expect(setup.ok(), await setup.text()).toBe(true);
    const bill = await request.post(api + '/finance/protected-costs', { headers, data: {
      name: 'Phone bill', amount: 23.17, category: 'UTILITIES', nextDueDate: nextPayday,
    } });
    expect(bill.ok(), await bill.text()).toBe(true);
    await page.addInitScript(value => {
      localStorage.setItem('token', value);
      localStorage.setItem('budgetbrain-compliance-v1', 'acknowledged');
    }, token);
    await page.goto('/connect-bank');
    await page.getByRole('button', { name: 'Load sample data', exact: true }).click();
    await expect(page.getByText(/Fictional sample history loaded/)).toBeVisible();
    const compare = page.getByRole('button', { name: 'Compare sample balance' });
    await compare.click();
    const apply = page.getByRole('button', { name: /Use \$1,248.37 in my plan/ });
    await expect(apply).toBeVisible();
    await expect(page.getByText('$328.22', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Keep my plan' }).click();
    await expect(apply).toHaveCount(0);
    const readState = async () => (await request.get(api + '/finance/financial-state', { headers })).json();
    expect((await readState()).availableBalanceCents).toBe(92015);
    await compare.click();
    await apply.click();
    await expect(page.getByText(/Your plan balance is now/)).toBeVisible();
    const state = await readState();
    expect(state.availableBalanceCents).toBe(124837);
    expect(state.safeToSpendCents).toBe(112520);
    await page.getByRole('link', { name: 'View dashboard' }).click();
    await expect(page.locator('.money-mode-hero')).toContainText('1,125.20');
  } finally {
    expect((await request.delete(api + '/auth/account', { headers, data: { password } })).ok()).toBe(true);
  }
});
