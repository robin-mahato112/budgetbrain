import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const api = 'http://127.0.0.1:5001';
const password = 'FictionalTest123!';
function dateIn(days) {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const today = ['year', 'month', 'day'].map(key => parts.find(part => part.type === key).value).join('-');
  return new Date(new Date(today + 'T00:00:00Z').getTime() + days * 86400000).toISOString().slice(0, 10);
}

test('guided onboarding and payday check-in preserve cents and reject replay', async ({ page, request }, testInfo) => {
  let token;
  try {
    await page.goto('/register');
    await page.getByLabel('Full name').fill('Fictional Guided User');
    await page.getByLabel('Email address').fill('guided-' + randomUUID() + '@example.com');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.getByRole('button', { name: 'I understand and want to continue' }).click();
    await expect(page).toHaveURL(/\/onboarding$/);
    token = await page.evaluate(() => localStorage.getItem('token'));
    const headers = { Authorization: 'Bearer ' + token };
    const next = () => page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('combobox', { name: 'Pay frequency' }).selectOption('WEEKLY');
    await next();
    await page.getByLabel('Last payday').fill(dateIn(-7));
    await next();
    await page.getByRole('combobox', { name: 'Pay amount' }).selectOption('true');
    await next();
    await page.getByLabel('Conservative expected pay').fill('784.65');
    await next();
    await page.getByLabel('Current balance').fill('684.37');
    await next();
    await expect(page.getByLabel('Safety buffer')).toHaveValue('78.46');
    await next();
    await page.getByRole('button', { name: 'Add a bill' }).click();
    await page.getByLabel('Bill name').fill('Room rent');
    await page.getByLabel('Bill amount').fill('278.65');
    await page.getByRole('combobox', { name: 'Bill frequency' }).selectOption('WEEKLY');
    await page.getByLabel('Next due date').fill(dateIn(1));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath('onboarding-bills.png'), fullPage: true });
    await next();
    await expect(page.getByText(/Suggested date only/)).toBeVisible();
    await page.getByLabel('Next payday').fill(dateIn(0));
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create my plan' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('link', { name: 'Check in', exact: true })).toBeVisible();
    const before = await (await request.get(api + '/api/finance/financial-state', { headers })).json();
    expect(before).toMatchObject({ availableBalanceCents: 68437, safetyBufferCents: 7846, incomeVaries: true, balanceFreshness: { ageDays: 0, stale: false } });
    const duplicate = await request.post(api + '/api/finance/onboarding', { headers, data: {
      currentBalance: 1, expectedIncome: 1, safetyBuffer: 0, incomeFrequency: 'WEEKLY', incomeVaries: false, lastPayday: dateIn(-7), nextPayday: dateIn(7), paydayConfirmed: true, bills: [],
    } });
    expect(duplicate.status()).toBe(409);
    const costs = await (await request.get(api + '/api/finance/protected-costs', { headers })).json();
    expect(costs).toHaveLength(1);

    await page.getByRole('link', { name: 'Check in', exact: true }).click();
    await page.getByLabel('Actual pay received').fill('612.37');
    await page.getByLabel('Balance after pay arrived').fill('903.28');
    await page.getByLabel('Confirmed next payday').fill(dateIn(7));
    await page.getByRole('checkbox').check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath('payday-checkin.png'), fullPage: true });
    await page.getByRole('button', { name: 'Confirm pay received' }).click();
    await expect(page.getByText('New cycle confirmed')).toBeVisible();
    await page.getByRole('link', { name: 'View updated dashboard' }).click();
    await expect(page.locator('.money-mode-hero')).toContainText('546.17');
    await page.reload();
    await expect(page.locator('.money-mode-hero')).toContainText('546.17');
    const after = await (await request.get(api + '/api/finance/financial-state', { headers })).json();
    expect(after).toMatchObject({ availableBalanceCents: 90328, expectedIncome: 612.37, lastActualIncome: 612.37, nextPayday: dateIn(7) });
    expect(after.upcomingObligations).toHaveLength(1);
    const replay = await request.post(api + '/api/finance/payday/check-in', { headers, data: { currentBalance: 903.28, actualIncome: 612.37, receivedDate: dateIn(0), nextPayday: dateIn(7), paydayConfirmed: true, planRevision: before.planRevision } });
    expect(replay.status()).toBe(409);
  } finally {
    if (token) expect((await request.delete(api + '/api/auth/account', { headers: { Authorization: 'Bearer ' + token }, data: { password } })).ok()).toBe(true);
  }
});
