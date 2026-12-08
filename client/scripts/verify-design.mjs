// Optional local visual QA: npm install --no-save --package-lock=false playwright
// Run with the API (5000) and Vite (5173) running. No financial records are modified.
// Ready/recovery screenshots use browser-only fixtures, never persisted demo data.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const base = process.env.PREVIEW_URL || 'http://localhost:5173';
const api = process.env.API_URL || 'http://localhost:5000';
const out = resolve('artifacts/design');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true, args: ['--disable-gpu'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
async function screenshot(name) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.screenshot({ path: resolve(out, name + '.png'), fullPage: true, animations: 'disabled' });
  if (name === 'desktop-ready-fixture') await page.screenshot({ path: resolve(out, 'desktop-preview.png'), animations: 'disabled' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, name + ': horizontal page overflow');
  await checkControlGeometry(name);
  console.log('Verified:', name);
}
async function checkControlGeometry(name) {
  const problems = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('.page-container button, .page-container input:not([type="file"]), .page-container select, .page-container textarea')].filter((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    });
    const issues = [];
    const label = (element) => element.getAttribute('aria-label') || element.textContent.trim().slice(0, 35) || element.tagName;
    for (let i = 0; i < controls.length; i++) {
      const a = controls[i].getBoundingClientRect();
      for (let j = i + 1; j < controls.length; j++) {
        const b = controls[j].getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) issues.push(label(controls[i]) + ' overlaps ' + label(controls[j]));
      }
      const card = controls[i].closest('.card');
      if (card && !controls[i].closest('.transactions-table-wrap')) {
        const bounds = card.getBoundingClientRect();
        if (a.right > bounds.right + 1 || a.left < bounds.left - 1) issues.push(label(controls[i]) + ' spills outside its card');
      }
    }
    return issues;
  });
  assert.deepEqual(problems, [], name + ': control geometry');
}
try {
  const login = await context.request.post(api + '/api/auth/login', { data: {
    email: process.env.DEMO_EMAIL || 'demo@budgetbrain.local',
    password: process.env.DEMO_PASSWORD || 'DemoPassword123',
  } });
  assert.equal(login.ok(), true, 'Demo login failed');
  const { token } = await login.json();
  await context.addInitScript((value) => localStorage.setItem('token', value), token);
  await page.goto(base);
  await page.getByRole('button', { name: 'I understand and want to continue' }).click();
  await page.getByRole('heading', { name: 'Big picture. Clear next move.' }).waitFor();
  await page.getByText('Where your balance goes').waitFor();
  await screenshot('desktop-live-setup');
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot('mobile-live-setup');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('.sidebar__close').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.activeElement?.className === 'sidebar__close', null, { timeout: 5000 });
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator(':focus').innerText(), 'Logout', 'Navigation must contain focus');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded'), 'false');
  await page.getByRole('link', { name: 'Complete payday setup' }).click();
  await page.waitForURL('**/payday-setup');
  await page.getByLabel('Current balance').waitFor();
  await screenshot('mobile-payday-setup');

  const headers = { Authorization: 'Bearer ' + token };
  const state = await (await context.request.get(api + '/api/finance/financial-state', { headers })).json();
  const insights = await (await context.request.get(api + '/api/finance/insights', { headers })).json();
  const next = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
  const ready = { ...state, readiness: { ready: true, checks: state.readiness.checks.map((c) => ({ ...c, ok: true })) },
    availableBalance: 2450, upcomingObligationsTotal: 1350, safetyBuffer: 250, safeToSpend: 850,
    dailySafeToSpend: 85, daysUntilPayday: 10, nextPayday: next(10), recurringNeedsReview: [],
    upcomingObligations: [
      { id: 'demo-rent', name: 'Rent', dueDate: next(2), amount: 1100 },
      { id: 'demo-groceries', name: 'Groceries', dueDate: next(4), amount: 180 },
      { id: 'demo-phone', name: 'Phone & internet', dueDate: next(6), amount: 70 },
    ],
  };
  const readyInsights = { ...insights,
    confidence: { level: 'High', checks: [{ ok: true, label: 'Payday and protected costs confirmed' }] },
    moneyPressure: { level: 'Low', reason: 'Your essentials and safety buffer are covered.' },
    moneyMode: { ...insights.moneyMode, name: 'Freedom Mode', status: 'freedom', currentBalance: 2450, protectedMoney: 1600, guiltFreeSpending: 850, suggestedSpendingLimit: 850, nextPayday: next(10) },
  };
  let recovery = false;
  await page.route('**/api/finance/financial-state', (route) => route.fulfill({ json: recovery ? { ...ready, availableBalance: 1400, safeToSpend: -200, dailySafeToSpend: 0 } : ready }));
  await page.route('**/api/finance/insights', (route) => route.fulfill({ json: recovery ? {
    ...readyInsights, moneyPressure: { level: 'High', reason: 'Protected costs exceed your entered balance.' },
    moneyMode: { ...readyInsights.moneyMode, status: 'recovery', name: 'Recovery Mode', currentBalance: 1400, recoveryGap: 200, guiltFreeSpending: 0, survivalPriorities: ['Housing and rent', 'Food basics'], pauseOrReduce: ['Dining out', 'Extra subscriptions'] },
  } : readyInsights }));
  await page.route('**/api/finance/affordability', (route) => route.fulfill({ json: { message: 'This preview purchase leaves $785.00 before payday.' } }));
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.goto(base);
  await page.getByText('Freedom Mode', { exact: true }).waitFor();
  await screenshot('desktop-ready-fixture');
  const purchaseButton = await page.getByRole('button', { name: 'Check purchase' }).boundingBox();
  assert.ok(purchaseButton.height <= 40 && purchaseButton.width < 200, 'Desktop purchase action should be compact');
  assert.equal(await page.getByLabel('Purchase amount', { exact: true }).evaluate((element) => getComputedStyle(element).fontSize), '30px', 'Amount typography must not be overridden by generic input styles');
  await page.getByLabel('Purchase amount', { exact: true }).fill('65');
  await page.getByLabel('Category', { exact: true }).fill('Dining');
  await page.getByRole('button', { name: 'Check purchase' }).click();
  await page.getByRole('status').filter({ hasText: 'This preview purchase leaves' }).waitFor();
  await page.getByLabel('Purchase amount', { exact: true }).fill('70');
  assert.equal(await page.getByText('This preview purchase leaves $785.00 before payday.').count(), 0, 'Old result must clear on edit');
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu').count(), 0);

  await page.evaluate(() => { localStorage.setItem('theme', 'dark'); });
  await page.reload();
  await page.getByText('Freedom Mode', { exact: true }).waitFor();
  await screenshot('desktop-dark-fixture');
  await page.evaluate(() => { localStorage.setItem('theme', 'light'); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByText('Freedom Mode', { exact: true }).waitFor();
  await screenshot('mobile-ready-fixture');
  await page.setViewportSize({ width: 320, height: 740 });
  await screenshot('mobile-small-fixture');
  recovery = true;
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.reload();
  await page.getByText('Recovery Mode', { exact: true }).waitFor();
  await screenshot('desktop-recovery-fixture');
  for (const route of ['/transactions', '/protected-essentials', '/settings', '/payday-setup', '/connect-bank', '/mini-guard']) {
    await page.goto(base + route);
    await page.locator('h1').waitFor();
    await screenshot('desktop-' + route.slice(1));
    for (const width of [320, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await screenshot(width + '-' + route.slice(1));
    }
    if (route === '/transactions') {
      await page.getByRole('button', { name: 'Edit Demo salary', exact: true }).click();
      await screenshot('transaction-edit-tablet');
      await page.setViewportSize({ width: 320, height: 800 });
      await screenshot('transaction-edit-mobile');
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    }
    await page.setViewportSize({ width: 1440, height: 1050 });
  }
  assert.deepEqual(errors, [], 'Browser runtime errors');
  console.log('All visual checks passed. Screenshots:', out);
} finally {
  await browser.close();
}
