import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const api = 'http://127.0.0.1:5001/api';
const password = 'FictionalImport123!';

test('remapped statement previews import only confirmed rows and concurrent imports deduplicate', async ({ page, request }) => {
  const email = 'csv-' + randomUUID() + '@example.com';
  const signup = await request.post(api + '/auth/register', { data: { name: 'Statement QA', email, password } });
  expect(signup.status()).toBe(201);
  const { token } = await signup.json();
  const headers = { Authorization: 'Bearer ' + token };
  const importUrl = api + '/finance/transactions/import';
  const confirm = id => request.post(importUrl + '/' + id + '/confirm', { headers });
  const rows = async () => (await request.get(api + '/finance/transactions', { headers })).json();
  try {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'I understand and want to continue' }).click();
    await page.goto('/transactions');
    const statement = ['Date,Description,Quoted,Settled', '2026-06-16,City Opal,-15.74,-17.28',
      '2026-06-16,City Opal,-15.74,-17.28', '31/02/2026,Cafe,3,3.20'].join('\n');
    const file = { name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(statement) };
    const input = page.locator('input[type=file]');
    await input.setInputFiles(file);
    const amount = page.getByRole('combobox', { name: 'Signed amount' });
    const submit = page.getByRole('button', { name: 'Confirm import' });
    await amount.selectOption('Quoted');
    await page.getByRole('button', { name: 'Refresh preview' }).click();
    await expect(page.getByText('-15.74', { exact: true })).toBeVisible();
    await amount.selectOption('Settled');
    await expect(submit).toBeDisabled();
    await page.getByRole('button', { name: 'Refresh preview' }).click();
    await expect(page.getByText('-17.28', { exact: true })).toBeVisible();
    expect(await rows()).toHaveLength(0);
    await submit.click();
    await expect(page.getByRole('status')).toContainText('1 transaction imported. Skipped 1 duplicate and 1 invalid row.');
    await input.setInputFiles(file);
    await amount.selectOption('Settled');
    await page.getByRole('button', { name: 'Refresh preview' }).click();
    await expect(page.getByText('2 possible duplicates')).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(await rows()).toHaveLength(1);

    const transactionCsv = 'Date,Description,Amount\n2026-06-17,Campus Cafe,-13.61';
    const preview = async () => {
      const result = await request.post(importUrl + '/preview', { headers: { ...headers, 'Content-Type': 'text/csv' }, data: transactionCsv });
      expect(result.status()).toBe(201);
      return result.json();
    };
    const [first, second] = await Promise.all([preview(), preview()]);
    expect(first.id).not.toEqual(second.id);
    const results = await Promise.all([confirm(first.id), confirm(second.id)]);
    const receipts = await Promise.all(results.map(response => response.json()));
    expect(receipts.map(result => result.imported).sort()).toEqual([0, 1]);
    expect(receipts.map(result => result.duplicates).sort()).toEqual([0, 1]);
    expect((await confirm(first.id)).status()).toBe(409);
    expect(await rows()).toHaveLength(2);
    const cafe = (await rows()).find(row => row.merchant === 'Campus Cafe');
    expect((await request.delete(api + '/finance/transactions/' + cafe.id, { headers })).status()).toBe(204);
    const reimport = await preview();
    expect(reimport.counts.valid).toBe(1);
    expect((await (await confirm(reimport.id)).json()).imported).toBe(1);
    await page.reload();
    await page.getByRole('button', { name: 'Suggest Campus Cafe as monthly' }).click();
    await expect(page.getByRole('status')).toContainText('Monthly payment suggested.');
    await page.getByRole('link', { name: 'Review recurring payments' }).click();
    await expect(page.getByText(/Campus Cafe.*13.61/)).toBeVisible();
    const state = async () => (await request.get(api + '/finance/financial-state', { headers })).json();
    expect((await state()).recurringNeedsReview.some(item => item.description === 'Campus Cafe')).toBe(true);
    await page.getByRole('button', { name: 'Protect', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Recurring payment is now protected.');
    expect((await state()).recurringNeedsReview).toHaveLength(0);
  } finally {
    expect((await request.delete(api + '/auth/account', { headers, data: { password } })).ok()).toBe(true);
  }
});
