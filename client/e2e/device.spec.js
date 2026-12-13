import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const origin = 'http://127.0.0.1:5181';
const button = (p, name) => p.getByRole('button', { name, exact: true });
const nav = (p, name) => p.locator('.sidebar').getByRole('link', { name, exact: true }).click();
const device = p => p.locator('.top-navbar .device-switch').click();
const errors = new Map();

test.beforeEach(async ({ page, context }) => {
  const problems = [];
  errors.set(page, problems);
  const watch = tab => tab.on('pageerror', err => problems.push(err.message));
  watch(page);
  context.on('page', watch);
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin && req.method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
    problems.push(req.resourceType() + ' sent to ' + url.origin);
    return route.abort();
  });
});

test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
  errors.delete(page);
});

async function createBudget(page, password) {
  await page.goto(origin);
  await device(page);
  await page.getByLabel('Budget name').fill('Personal test budget');
  await page.locator('[name=passphrase]').fill(password);
  await page.getByLabel('Repeat passphrase').fill(password);
  await button(page, 'Create my budget').click();
  await expect(page.getByLabel('Current balance')).toBeVisible();
}

async function unlock(page, password) {
  await page.locator('[name=passphrase]').fill(password);
  await button(page, 'Unlock budget').click();
}

test('sample forecast, purchase preview and AI coach agree without sending any data', async ({ page }) => {
  await page.goto(origin);
  const forecast = page.locator('.runway-result');
  await expect(forecast).toContainText('$90 left');
  await page.locator('.scenario-shift').click();
  await expect(forecast).toContainText('$90 short');
  await page.getByRole('button', { name: /Reduce extras to/ }).click();
  await expect(forecast).toContainText('$0 left');
  await button(page, 'Reset scenario').click();
  await page.getByLabel('Purchase amount').fill('120');
  await button(page, 'Check purchase').click();
  await expect(page.locator('.purchase-context')).toContainText('$30 short');
  await button(page, 'Explain this purchase').click();
  await expect(page.locator('.afford-result')).toContainText('Calculated on this device');
  await nav(page, 'AI coach');
  await button(page, 'What if I miss a shift?').click();
  await expect(page.locator('.coach-response')).toContainText('$90');
  await nav(page, 'Dashboard');
  await expect(forecast).toContainText('$90 left');
});

test('personal plans, Smart Add and goals survive a lock, deletion and encrypted restore', async ({ page }) => {
  const pass = randomUUID();
  await createBudget(page, pass);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  const payday = new Date(Date.parse(today) + 5 * 86400000).toISOString().slice(0, 10);
  await page.getByLabel('Current balance').fill('900');
  await page.getByLabel('Next payday').fill(payday);
  await page.getByLabel('Expected pay amount').fill('1400');
  await button(page, 'Save payday setup').click();
  await expect(page.getByText(/Payday setup saved/)).toBeVisible();
  await nav(page, 'Smart Add');
  await page.getByLabel('Quick add sentence').fill('I got paid $500 from Private Cafe');
  await button(page, 'Preview sentence').click();
  await button(page, 'Save confirmed').click();
  await expect(button(page, 'Save confirmed')).toHaveCount(0);
  await nav(page, 'Dashboard');
  await expect(page.locator('.money-mode-hero')).toHaveText('$1,400');
  await expect(page.locator('.transaction-list')).not.toContainText('Fresh market');
  await nav(page, 'Goals & limits');
  await button(page, 'Add goal').click();
  await page.getByLabel('Goal name').fill('Summer travel');
  await page.getByLabel('Target amount').fill('800');
  await page.getByLabel('Saved so far').fill('100');
  await button(page, 'Save goal').click();
  await expect(button(page, 'Edit Summer travel')).toBeVisible();
  await nav(page, 'Settings');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download encrypted backup').click()]);
  const buffer = await readFile(await download.path());
  expect(Object.keys(JSON.parse(buffer)).sort()).toEqual(['ciphertext', 'format', 'iv', 'salt']);
  const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  for (const text of ['Summer travel', 'Private Cafe', 'Personal test budget', pass]) {
    expect(buffer.toString()).not.toContain(text);
    expect(storage).not.toContain(text);
  }
  await page.reload();
  await unlock(page, randomUUID());
  await expect(page.getByRole('alert')).toContainText('Could not unlock');
  await button(page, 'Explore the sample budget').click();
  await expect(page.locator('.runway-result')).toContainText('$90 left');
  await nav(page, 'Goals & limits');
  await expect(button(page, 'Edit Emergency fund')).toBeVisible();
  await expect(button(page, 'Edit Summer travel')).toHaveCount(0);
  await device(page);
  await unlock(page, pass);
  await nav(page, 'Settings');
  await page.locator('summary').filter({ hasText: 'Delete this budget' }).click();
  await page.getByLabel('Passphrase to delete').fill(pass);
  page.once('dialog', dialog => dialog.accept());
  await button(page, 'Delete this budget').click();
  await expect(page.locator('.runway-result')).toContainText('$90 left');
  await device(page);
  await button(page, 'Restore encrypted backup').click();
  await page.getByLabel('Encrypted backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer });
  await page.locator('[name=passphrase]').fill(pass);
  await button(page, 'Restore backup').click();
  await expect(page.locator('.money-mode-hero')).toHaveText('$1,400');
  await expect(page.locator('.transaction-list')).toContainText('Private Cafe');
  await nav(page, 'Goals & limits');
  await expect(button(page, 'Edit Summer travel')).toBeVisible();
});

test('a personal budget locks after 15 minutes of inactivity', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  await createBudget(page, randomUUID());
  await page.clock.fastForward(14 * 60_000);
  await expect(page.getByLabel('Current balance')).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(button(page, 'Unlock budget')).toBeVisible();
});

test('changing a passphrase locks another tab and invalidates the old passphrase', async ({ page, context }) => {
  const pass = randomUUID(), next = randomUUID();
  await createBudget(page, pass);
  const other = await context.newPage();
  await other.goto(origin);
  await unlock(other, pass);
  await expect(other.locator('.money-mode-hero')).toBeVisible();
  await nav(page, 'Settings');
  await page.getByLabel('Current passphrase').fill(pass);
  await page.getByLabel('New passphrase', { exact: true }).fill(next);
  await page.getByLabel('Confirm new passphrase').fill(next);
  await button(page, 'Change passphrase').click();
  await expect(button(other, 'Unlock budget')).toBeVisible();
  await unlock(other, pass);
  await expect(other.getByRole('alert')).toContainText('Could not unlock');
  await unlock(other, next);
  await expect(other.locator('.money-mode-hero')).toBeVisible();
});

test('mobile users can open every budget screen directly', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  for (const path of ['/', '/planner', '/payday-setup', '/targets', '/coach', '/transactions', '/smart-add',
    '/protected-essentials', '/mini-guard', '/settings', '/connect-bank', '/privacy', '/terms']) {
    await page.goto(origin + path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('a browser with site data blocked can still explore the sample', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['indexedDB', 'localStorage']) {
      Object.defineProperty(window, name, { get() { throw new DOMException('Blocked', 'SecurityError'); } });
    }
  });
  await page.goto(origin);
  await expect(page.locator('.runway-result')).toContainText('$90 left');
  await device(page);
  await expect(page.getByRole('alert')).toContainText('Storage is unavailable');
  await button(page, 'Use sample budget').click();
  await expect(page.locator('.runway-result')).toContainText('$90 left');
});
