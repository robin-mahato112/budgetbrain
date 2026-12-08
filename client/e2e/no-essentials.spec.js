import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const api = 'http://127.0.0.1:5001/api';
const password = 'FictionalZero123!';
const dateIn = days => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(Date.now() + days * 86400000));

test('a user can confirm no bills, revoke, and later add a real essential', async ({ page, request }) => {
  const email = 'no-bills-' + randomUUID() + '@example.com';
  const created = await request.post(api + '/auth/register', { data: { name: 'No bills QA', email, password } });
  expect(created.status()).toBe(201);
  const headers = { Authorization: 'Bearer ' + (await created.json()).token };
  const state = async () => (await request.get(api + '/finance/financial-state', { headers })).json();
  try {
    expect((await state()).noEssentialsConfirmed).toBe(false);
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'I understand and want to continue' }).click();
    await page.goto('/onboarding');
    const next = () => page.getByRole('button', { name: 'Continue', exact: true }).click();
    await next();
    await page.getByLabel('Last payday').fill(dateIn(-3));
    await next();
    await next();
    await page.getByLabel('Conservative expected pay').fill('501.13');
    await next();
    await page.getByLabel('Current balance').fill('305.19');
    await next();
    await page.getByLabel('Safety buffer').fill('30.15');
    await next();
    await page.getByLabel('I have no essential bills to protect.').check();
    await next();
    await page.getByLabel('Next payday').fill(dateIn(7));
    await page.getByLabel('I have checked this payday and reviewed my balance and bills.').check();
    await page.getByRole('button', { name: 'Create my plan' }).click();
    await expect(page.locator('.money-mode-hero')).toContainText('275.04');
    await page.goto('/protected-essentials');
    await page.getByRole('button', { name: 'Revoke confirmation' }).click();
    await expect(page.getByRole('status')).toContainText('Confirmation removed');
    expect((await state()).readiness.ready).toBe(false);
    await page.getByRole('button', { name: 'Confirm I have no essential bills' }).click();
    await expect(page.getByRole('status')).toContainText('No essential bills confirmed');
    expect((await state()).readiness.ready).toBe(true);
    const bill = await request.post(api + '/finance/protected-costs', { headers, data: {
      name: 'Phone plan', category: 'UTILITIES', amount: 21.37, nextDueDate: dateIn(1),
    } });
    expect(bill.status()).toBe(201);
    expect(await state()).toMatchObject({ safeToSpendCents: 25367, noEssentialsConfirmed: false });
    const conflict = await request.put(api + '/finance/no-essentials', { headers, data: { confirmed: true } });
    expect(conflict.status()).toBe(409);
  } finally {
    expect((await request.delete(api + '/auth/account', { headers, data: { password } })).status()).toBe(200);
  }
});
