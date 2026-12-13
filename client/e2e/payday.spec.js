import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const tomorrow = (days = 1) => {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  return new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
};
const button = (page, name) => page.getByRole('button', { name, exact: true });
const navigate = (page, name) => page.locator('.sidebar').getByRole('link', { name, exact: true }).click();
const hero = (page) => page.locator('.money-mode-hero');
const pass = 'Test9-' + randomUUID();
const errors = new Map();

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on('pageerror', (error) => errors.get(page).push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  errors.delete(page);
});

async function register(page, name = 'Test user') {
  const email = randomUUID() + '@example.com';
  await page.goto('/register');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(pass);
  await page.getByRole('checkbox').check();
  await button(page, 'Create account').click();
  await button(page, 'I understand and want to continue').click();
  await expect(hero(page)).toHaveText('Setup needed');
  return email;
}

async function setPlan(page) {
  await navigate(page, 'Payday Setup');
  await page.getByLabel('Current balance').fill('900');
  await page.getByLabel('Next payday').fill(tomorrow(5));
  await page.getByLabel('Expected pay amount').fill('1400');
  await page.getByLabel('Income confidence').selectOption('uncertain');
  for (let index = 0; index < 2; index++) {
    await button(page, 'Save payday setup').click();
    await expect(page.getByText(/Payday setup saved/)).toBeVisible();
  }
  await navigate(page, 'Dashboard');
  await expect(hero(page)).toHaveText('$900');
}

test('first login and same-tab account changes always load the signed-in account', async ({ page }) => {
  const first = await register(page, 'Alpha Test');
  await setPlan(page);
  await page.getByLabel('Quick add sentence').fill('I got paid $500 from Cafe');
  await button(page, 'Preview sentence').click();
  await expect(page.getByLabel('Item 1 type')).toHaveValue('income');
  await button(page, 'Save confirmed').click();
  await expect(hero(page)).toHaveText('$1,400');
  await expect(page.locator('.transaction-list')).toContainText('Cafe');
  await button(page, 'Logout').click();
  await page.getByRole('link', { name: 'Create an account' }).click();
  await register(page, 'Beta Test');
  await expect(page.locator('.transaction-list')).not.toContainText('Cafe');
  await navigate(page, 'Transactions');
  await expect(page.locator('tbody')).not.toContainText('Cafe');
  await button(page, 'Logout').click();
  await page.getByLabel('Email address').fill(first);
  await page.getByLabel('Password', { exact: true }).fill(pass);
  await button(page, 'Sign in').click();
  await expect(hero(page)).toHaveText('$1,400');
  await expect(page.locator('.transaction-list')).toContainText('Cafe');
});

test('a posted payment releases its reserve and what-if leaves the balance intact', async ({ page }) => {
  await register(page);
  await setPlan(page);
  await navigate(page, 'Protected Essentials');
  await page.getByLabel('Name', { exact: true }).fill('Rent');
  await page.getByLabel('Amount', { exact: true }).fill('300');
  await page.getByLabel('Next due date').fill(tomorrow());
  await button(page, 'Save protected essential').click();
  await expect(button(page, 'Mark paid')).toBeVisible();
  await navigate(page, 'Dashboard');
  await expect(hero(page)).toHaveText('$600');
  await page.getByLabel('Purchase amount').fill('125');
  await button(page, 'Check purchase').click();
  await expect(page.locator('.afford-result')).toContainText('475.00');
  await expect(page.locator('.plan-simulation')).toContainText('30 days');
  await navigate(page, 'Protected Essentials');
  await button(page, 'Mark paid').click();
  await expect(page.getByText('Payment recorded.')).toBeVisible();
  await navigate(page, 'Dashboard');
  await expect(hero(page)).toHaveText('$600');
  await expect(page.locator('.transaction-list')).toContainText('Rent');
  await navigate(page, 'Planner');
  await page.getByLabel('Shift name').fill('Sunday');
  await page.getByLabel('Pay date').fill(tomorrow(2));
  await page.getByLabel('Paid hours').fill('7.5');
  await page.getByLabel('Hourly rate').fill('30');
  await page.getByLabel('Rate multiplier').fill('1.5');
  await expect(page.locator('.plan-pay-preview')).toContainText('$337.50');
  await button(page, 'Save shift').click();
  await expect(button(page, 'Edit Sunday')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Edit Sunday')).toBeVisible();
});

test('CSV retries, ledger correction, deletion and search isolation', async ({ page }) => {
  await register(page);
  await navigate(page, 'Transactions');
  const csv = ['date,description,amount,type',tomorrow(0) + ',Rent,-300,expense',tomorrow(0) + ',Salary,1400,income'].join('\n');
  for (let i = 0; i < 2; i++) {
    await page.locator('.import-card input[type=file]').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await button(page, 'Import CSV').click();
    await expect(page.locator('.import-card')).toContainText(i ? 'Skipped 2 duplicates' : '2 transactions imported');
  }
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByLabel('Search transactions').fill('Salary');
  await button(page, 'Search').click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await navigate(page, 'Dashboard');
  await expect(page.locator('.transaction-list')).toContainText('Rent');
  await navigate(page, 'Transactions');
  await button(page, 'Edit Rent').click();
  await page.getByLabel('Merchant or description').fill('Room rent');
  await page.getByLabel('Amount', { exact: true }).fill('380');
  await button(page, 'Save transaction').click();
  await expect(page.locator('tbody')).toContainText('380.00');
  await button(page, 'Delete Room rent').click();
  await button(page, 'Confirm deletion').click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody')).toContainText('Salary');
});

test('preferences persist without a logout, and all seven screens plus Planner fit mobile', async ({ page }) => {
  await register(page);
  await navigate(page, 'Settings');
  await page.getByRole('tab', { name: 'Notifications' }).click();
  await page.getByLabel('Payday reminder').uncheck();
  await button(page, 'Save notifications').click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Payday reminder')).not.toBeChecked();
  await page.getByRole('tab', { name: 'Payday', exact: true }).click();
  await page.getByLabel('Default payday').selectOption('Tuesday');
  await button(page, 'Save payday preferences').click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Default payday')).toHaveValue('Tuesday');
  await button(page, 'Use dark theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await navigate(page, 'Connect Bank');
  await page.getByLabel('Choose demo scenario').selectOption('watch');
  await button(page, 'Connect Demo Bank').click();
  await expect(button(page, 'Sync Demo Bank')).toBeVisible();
  await navigate(page, 'Dashboard');
  await expect(hero(page)).toHaveText('$80');
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/planner', '/transactions', '/settings', '/payday-setup', '/protected-essentials', '/mini-guard', '/connect-bank']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
  }
  await expect(page.getByLabel('Choose demo scenario')).toHaveValue('watch');
  await button(page, 'Sync Demo Bank').click();
  await expect(page.getByText(/Demo bank connected successfully/)).toBeVisible();
  await button(page, 'Disconnect').click();
  await expect(button(page, 'Connect Demo Bank')).toBeVisible();
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  await page.goto('/terms');
  await expect(page.getByRole('heading', { name: 'Terms of use' })).toBeVisible();
});

test('the local demo credentials open the seeded plan', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill('demo@budgetbrain.local');
  await page.getByLabel('Password', { exact: true }).fill('DemoPassword123!');
  await button(page, 'Sign in').click();
  await button(page, 'I understand and want to continue').click();
  await expect(hero(page)).toHaveText('$555');
  await expect(page.locator('.transaction-list')).toContainText('Demo rent');
});

test('a dated receipt resumes after reload and posts only the reviewed total', async ({ page }) => {
  await register(page);
  await setPlan(page);
  await page.locator('.file-drop input[type=file]').setInputFiles({
    name: 'receipt.txt', mimeType: 'text/plain',
    buffer: Buffer.from(['Green Grocer', tomorrow(0), 'Subtotal $80', 'Total $82.40'].join('\n')),
  });
  await button(page, 'Detect details').click();
  const amount = page.getByLabel('Amount', { exact: true });
  await expect(amount).toHaveValue('82.4');
  await page.reload();
  await page.getByText('Resume a preview (1)').click();
  await page.getByRole('button', { name: /receipt.txt/ }).click();
  await expect(amount).toHaveValue('82.4');
  await expect(hero(page)).toHaveText('$900');
  await amount.fill('80.25');
  await page.getByLabel('Merchant', { exact: true }).fill('Green Grocer');
  await page.locator('.extraction-preview').getByLabel('Category', { exact: true }).fill('Groceries');
  await button(page, 'Save confirmed').click();
  await expect(hero(page)).toHaveText('$819.75');
  await expect(page.locator('.transaction-list')).toContainText('Green Grocer');
});

test('signed-in missed shift simulations match a saved cancellation and restoration', async ({ page }) => {
  await register(page);
  await setPlan(page);
  await navigate(page, 'Planner');
  await page.getByLabel('Shift name').fill('Café lunch');
  await page.getByLabel('Pay date').fill(tomorrow(2));
  await page.getByLabel('Paid hours').fill('6');
  await page.getByLabel('Hourly rate').fill('30');
  await page.locator('form').filter({ has: page.getByLabel('Shift name') }).getByRole('checkbox').check();
  await button(page, 'Save shift').click();
  await expect(button(page, 'Cancel shift')).toBeVisible();
  await navigate(page, 'Dashboard');
  await page.getByLabel('Daily extras').fill('200');
  await expect(page.locator('.runway-result')).toContainText('$80 left');
  await page.getByLabel('What if a shift falls through?').selectOption({ index: 1 });
  await expect(page.locator('.runway-result')).toContainText('$100 short');
  await page.getByRole('button', { name: /Reduce extras/ }).click();
  await expect(page.locator('.runway-result')).toContainText('$0 left');
  await navigate(page, 'Planner');
  await button(page, 'Cancel shift').click();
  await expect(button(page, 'Restore shift')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Restore shift')).toBeVisible();
  await navigate(page, 'Dashboard');
  await page.getByLabel('Daily extras').fill('200');
  await expect(page.locator('.runway-result')).toContainText('$100 short');
  await expect(hero(page)).toHaveText('$900');
  await navigate(page, 'Planner');
  await button(page, 'Restore shift').click();
  await button(page, 'Edit Café lunch').click();
  await button(page, '1 hour less').click();
  await expect(page.locator('.plan-pay-preview')).toContainText('$30 less');
  await button(page, 'Save changes').click();
  await expect(page.getByText(/Shift shortened/)).toBeVisible();
  await navigate(page, 'Dashboard');
  await page.getByLabel('Daily extras').fill('200');
  await expect(page.locator('.runway-result')).toContainText('$50 left');
});
