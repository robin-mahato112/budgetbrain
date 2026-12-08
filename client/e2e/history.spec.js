import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const api = 'http://127.0.0.1:5001/api';
const password = 'FictionalHistory123!';
const upcomingDate = () => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
test('a bill edit is traceable, private, exportable and removed with its owner', async ({ request, page }) => {
  const accounts = [];
  const createAccount = async () => {
    const email = 'history-' + randomUUID() + '@example.com';
    const response = await request.post(api + '/auth/register', { data: { name: 'History QA', email, password } });
    expect(response.status()).toBe(201);
    const { token } = await response.json();
    const account = { headers: { Authorization: 'Bearer ' + token }, email };
    accounts.push(account);
    return account;
  };
  try {
    const owner = await createAccount();
    const other = await createAccount();
    const create = await request.post(api + '/finance/protected-costs', { headers: owner.headers, data: {
      name: 'Station rent', category: 'HOUSING', amount: 729.13, frequency: 'FORTNIGHTLY', nextDueDate: upcomingDate(),
    } });
    expect(create.status()).toBe(201);
    const { protectedCost } = await create.json();
    const edit = await request.patch(api + '/finance/protected-costs/' + protectedCost.id,
      { headers: owner.headers, data: { amount: 742.21, enabled: false } });
    expect(edit.status()).toBe(200);
    const history = await (await request.get(api + '/plan-history', { headers: owner.headers })).json();
    expect(history.entries).toHaveLength(2);
    expect(history.entries[0]).toMatchObject({ label: 'Station rent', operation: 'UPDATE', changes: {
      enabled: { before: true, after: false }, amount: { before: 729.13, after: 742.21 },
    } });
    const foreign = await (await request.get(api + '/plan-history?before=' + history.entries[0].id, { headers: other.headers })).json();
    expect(foreign.entries).toEqual([]);
    const exported = await (await request.get(api + '/auth/export', { headers: owner.headers })).json();
    expect(exported.data.planHistory).toHaveLength(2);
    expect(exported.data.protectedCosts).toHaveLength(1);
    expect(exported.data).toHaveProperty('lastActualIncome');
    expect(exported.data).not.toHaveProperty('passwordHash');

    await page.goto('/login');
    await page.getByLabel('Email address').fill(owner.email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'I understand and want to continue' }).click();
    await page.goto('/settings#history');
    await page.locator('summary').filter({ hasText: 'Updated Station rent' }).click();
    await expect(page.getByText('729.13 → 742.21')).toBeVisible();
    await expect(page.getByText('Yes → No')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  } finally {
    for (const account of accounts) {
      const deleted = await request.delete(api + '/auth/account', { headers: account.headers, data: { password } });
      expect(deleted.status()).toBe(200);
      expect((await request.get(api + '/plan-history', { headers: account.headers })).status()).toBe(401);
    }
  }
});
