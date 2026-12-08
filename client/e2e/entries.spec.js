import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const api = 'http://127.0.0.1:5001/api';

test('casual worker checks a weekend payday, records mixed entries, and protects an unpaid bill', async ({ page, request }) => {
  const password = 'SampleEntries123!';
  const email = 'entries-' + randomUUID() + '@example.com';
  const registration = await request.post(api + '/auth/register', { data: { name: 'Casual Worker', email, password } });
  expect(registration.status()).toBe(201);
  const { token } = await registration.json();
  const headers = { Authorization: 'Bearer ' + token };
  const get = async path => (await request.get(api + '/finance/' + path, { headers })).json();
  try {
    const { window } = await get('financial-state');
    const saturday = new Date(window.from + 'T00:00:00Z');
    saturday.setUTCDate(saturday.getUTCDate() + 7 + (6 - saturday.getUTCDay()));
    const plan = { nextPayday: saturday.toISOString().slice(0, 10), currentBalance: 463.29, safetyBuffer: 47.51,
      expectedIncome: 647.84, incomeFrequency: 'WEEKLY', paydayConfirmed: true, incomeVaries: true };
    const save = data => request.put(api + '/finance/payday', { headers, data });
    expect(await (await save(plan)).json()).toMatchObject({ saved: false, requiresConfirmation: true });
    expect((await get('payday')).nextPayday).toBeNull();
    const monday = new Date(saturday.getTime() + 2 * 86400000).toISOString().slice(0, 10);
    expect(await (await save({ ...plan, holidayPaydayRule: 'NEXT_BUSINESS_DAY' })).json()).toMatchObject({ saved: true, nextPayday: monday + 'T00:00:00.000Z' });
    const before = await get('financial-state');
    await save({ ...plan, currentBalance: 300, safetyBuffer: 50, balanceReviewed: false, nextPayday: monday });
    const review = await get('financial-state');
    expect(review.availableBalanceCents).toBe(46329);
    expect(review.balanceFreshness).toEqual(before.balanceFreshness);
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'I understand and want to continue' }).click();
    await page.goto('/');
    await page.getByLabel('Quick add sentence').fill('I earned $647.84 from Wharf Bistro yesterday and paid $14.65 for lunch today');
    await page.getByRole('button', { name: 'Preview sentence' }).click();
    await expect(page.getByLabel('Item 1 type')).toHaveValue('income');
    await expect(page.getByLabel('Item 2 type')).toHaveValue('expense');
    await page.getByLabel('Item 2 description').fill('Lunch after shift');
    await page.getByLabel('Item 2 amount').fill('13.95');
    expect((await get('transactions')).length).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole('button', { name: 'Save confirmed' }).click();
    await expect(page.getByText('2 confirmed items saved.')).toBeVisible();
    const rows = await get('transactions');
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ merchant: 'Wharf Bistro', type: 'income', amount: 647.84 }),
      expect.objectContaining({ merchant: 'Lunch after shift', type: 'expense', amount: -13.95 }),
    ]));
    await page.getByLabel('Document type').selectOption('bill');
    await page.locator('.smart-entry-card input[type=file]').setInputFiles({
      name: 'energy.txt', mimeType: 'text/plain', buffer: Buffer.from('Harbour Energy\nTotal $32.67\nDue ' + window.from + '\nNot yet paid'),
    });
    await page.getByRole('button', { name: 'Preview document' }).click();
    await expect(page.getByLabel('Payment Status')).toHaveValue('due');
    await page.getByRole('button', { name: 'Protect unpaid bill' }).click();
    await expect(page.getByText('Unpaid bill added to Protected Essentials.')).toBeVisible();
    expect(await get('protected-costs')).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Harbour Energy' })]));
    expect((await get('transactions')).length).toBe(2);
    const state = await get('financial-state');
    expect(state).toMatchObject({ availableBalanceCents: 46329, safeToSpendCents: 38062 });
  } finally {
    expect((await request.delete(api + '/auth/account', { headers, data: { password } })).ok()).toBe(true);
  }
});
