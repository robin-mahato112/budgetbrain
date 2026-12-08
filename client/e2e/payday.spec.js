import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const api = 'http://127.0.0.1:5001';
const password = 'FictionalTest123!';
function dateIn(days) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function saveConfirmedPayday(page) {
  await page.getByRole('button', { name: 'Save payday setup' }).click();
  await expect(page.getByRole('status')).not.toBeEmpty();
  // Dates are deliberately fixed by this test, even when that calendar day is a weekend/holiday.
  if ((await page.getByRole('status').innerText()).includes('Your payday falls on')) {
    await page.getByRole('combobox', { name: /When do you normally receive pay/ }).selectOption('SAME_DATE');
    await page.getByRole('button', { name: 'Save payday setup' }).click();
  }
  await expect(page.getByRole('status')).toContainText('Payday setup saved');
}
test('saved payday plan, recurring bill, pause, shortfall and user isolation', async ({ page, request }, testInfo) => {
  let token; let otherToken;
  try {
    await page.goto('/register');
    await page.getByLabel('Full name').fill('Fictional QA User');
    await page.getByLabel('Email address').fill('qa-' + randomUUID() + '@example.com');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.getByRole('button', { name: 'I understand and want to continue' }).click();
    await expect(page.getByText(/No live bank connection/)).toBeVisible();
    token = await page.evaluate(() => localStorage.getItem('token'));
    const headers = { Authorization: 'Bearer ' + token };

    await page.goto('/payday-setup');
    await page.getByLabel('Current balance', { exact: true }).fill('684.37');
    await page.getByLabel('Next payday', { exact: true }).fill(dateIn(14));
    await page.getByLabel('Conservative expected pay').fill('784.65');
    await page.getByLabel('Safety buffer').fill('87.29');
    await saveConfirmedPayday(page);

    await page.goto('/protected-essentials');
    await page.getByLabel('Name', { exact: true }).fill('Room rent');
    await page.getByLabel('Amount', { exact: true }).fill('278.65');
    await page.getByRole('combobox', { name: 'Frequency', exact: true }).selectOption('WEEKLY');
    await page.getByLabel('Next due date').fill(dateIn(1));
    await page.getByRole('button', { name: 'Save protected essential' }).click();
    await expect(page.getByRole('status')).toHaveText('Protected essential saved.');
    await page.goto('/');
    await expect(page.locator('.money-mode-hero')).toContainText('39.78');
    await page.reload();
    await expect(page.locator('.money-mode-hero')).toContainText('39.78');
    const state = await (await request.get(api + '/api/finance/financial-state', { headers })).json();
    expect(state.safeToSpendCents).toBe(3978);
    expect(state.upcomingObligations).toHaveLength(2);
    await page.getByText('Inspect every counted and excluded expense').click();
    await expect(page.getByText('Counted in protected costs')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath('payday-plan.png'), fullPage: true });

    const other = await request.post(api + '/api/auth/register', { data: { name: 'Other QA User', email: 'qa-' + randomUUID() + '@example.com', password } });
    expect(other.status()).toBe(201);
    otherToken = (await other.json()).token;
    const privateCost = state.upcomingObligations[0].protectedCostId;
    for (const method of ['get', 'patch', 'delete']) {
      const response = await request[method](api + '/api/finance/protected-costs/' + privateCost,
        { headers: { Authorization: 'Bearer ' + otherToken }, ...(method === 'patch' ? { data: { enabled: false } } : {}) });
      expect(response.status()).toBe(404);
    }
    const otherState = await (await request.get(api + '/api/finance/financial-state', { headers: { Authorization: 'Bearer ' + otherToken } })).json();
    expect(otherState.upcomingObligations).toEqual([]);

    await page.goto('/protected-essentials');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Protected cost paused.');
    const paused = await (await request.get(api + '/api/finance/financial-state', { headers })).json();
    expect(paused.excludedObligations[0].reason).toBe('Paused by you');
    expect(paused.upcomingObligations).toEqual([]);
    await page.getByRole('button', { name: 'Enable', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Protected cost enabled.');
    const resumed = await (await request.get(api + '/api/finance/financial-state', { headers })).json();
    expect(resumed.upcomingObligations).toHaveLength(2);
    expect(resumed.safeToSpendCents).toBe(3978);
    await page.goto('/payday-setup');
    await expect(page.getByLabel('Current balance', { exact: true })).toHaveValue('684.37');
    await page.getByLabel('Current balance', { exact: true }).fill('10.01');
    await saveConfirmedPayday(page);
    await page.goto('/');
    await expect(page.getByText('Recovery gap', { exact: true })).toBeVisible();
    await expect(page.locator('.money-mode-hero')).toContainText('634.58');
  } finally {
    // Only accounts created by this test are removed; no database reset.
    for (const ownToken of [token, otherToken].filter(Boolean)) {
      const response = await request.delete(api + '/api/auth/account', { headers: { Authorization: 'Bearer ' + ownToken }, data: { password } });
      expect(response.ok()).toBe(true);
    }
  }
});
