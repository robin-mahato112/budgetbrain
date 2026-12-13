import { expect, test } from '@playwright/test';

test('phone demo answers typed questions locally and previews a price before applying it', async ({ page }) => {
  const errors = [], external = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:5181' && !url.pathname.startsWith('/api/')) return route.continue();
    external.push(url.origin + url.pathname);
    return route.abort();
  });
  await page.goto('http://127.0.0.1:5181/try/#phone');
  const result = page.getByRole('status');
  const question = page.getByLabel('Ask a budget question');
  const ask = name => page.getByRole('button', { name, exact: true }).click();
  const reply = page.locator('.reply');
  await expect(result).toContainText('$50 short');
  for (const width of [1360, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  for (const [label, text] of [['Explain the result', '$250'], ['What if I wait?', '$600'], ['What could I change?', '$50']]) {
    await ask(label);
    await expect(reply).toContainText(text);
  }
  await question.fill('What if the phone cost $520?');
  await question.press('Enter');
  await expect(reply).toContainText('$80 left');
  await expect(result).toContainText('$50 short');
  await ask('Use this phone price');
  await expect(result).toContainText('$80 left');
  await expect(reply).toHaveCount(0);
  await ask('$600');
  await expect(result).toContainText('$0 left');
  await ask('$500');
  await expect(result).toContainText('$100 left');
  await page.getByLabel('Rent tomorrow', { exact: true }).fill('400');
  await expect(result).toContainText('$0 left');
  await ask('Reset');
  await expect(result).toContainText('$50 short');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test.describe('interactive payday demo', () => {
  test.beforeEach(async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === 'http://127.0.0.1:5181' && !url.pathname.startsWith('/api/')) return route.continue();
      errors.push(url.origin + url.pathname);
      return route.abort();
    });
    page.verifyLocal = () => expect(errors).toEqual([]);
    await page.goto('http://127.0.0.1:5181/try/');
    await expect(page.locator('.pd-verdict h2')).toHaveText('$90 left');
  });
  test.afterEach(({ page }) => page.verifyLocal());

  test('on-device coach previews, applies and undoes a shorter shift without a network request', async ({ page }) => {
    const question = page.getByLabel('Ask a payday question');
    await question.fill('What if I work 3 hours?');
    await question.press('Enter');
    await expect(page.locator('.bb-coach-answer')).toContainText('$0 left');
    await expect(page.locator('.pd-verdict h2')).toHaveText('$90 left');
    await page.locator('.bb-coach-apply').click();
    await expect(page.getByLabel('Shift hours')).toHaveValue('3');
    await expect(page.locator('.pd-verdict h2')).toHaveText('$0 left');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.pd-verdict h2')).toHaveText('$90 left');
    await question.fill('Can I afford a $125.35 phone?');
    await question.press('Enter');
    await expect(page.locator('.bb-coach-answer')).toContainText('$35.35');
    await page.locator('.bb-coach-apply').click();
    await expect(page.locator('.pd-verdict h2')).toHaveText('$35.35 short');
    await page.getByRole('link', { name: 'Phone example' }).click();
    await expect(page.locator('.verdict-text')).toContainText('$50 short');
    await page.getByRole('link', { name: 'Payday plan' }).click();
    await expect(page.locator('.pd-verdict h2')).toHaveText('$35.35 short');
  });

  test('lost pay, partial fixes, no buffer, undo and reset on mobile', async ({ page }) => {
    const verdict = page.locator('.pd-verdict');
    await page.setViewportSize({ width: 390, height: 790 });
    await page.getByRole('button', { name: 'Cancel shift' }).click();
    await expect(verdict).toContainText('$90 short');
    await expect(verdict).toContainText('First short by $60');
    await expect(verdict).toContainText('Utilities');
    await expect(page.locator('.pd-recovery')).toContainText('$50 still short');
    await page.getByRole('button', { name: /Pause subscription/ }).click();
    await expect(verdict).toContainText('$50 short');
    await page.getByRole('button', { name: /Try \$20\/day/ }).click();
    await expect(verdict).toContainText('$0 left');
    await expect(page.locator('.pd-status')).toHaveText('No buffer');
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: /Try \$12\/day/ }).click();
    await expect(verdict).toContainText('$0 left');
    await page.getByRole('button', { name: 'Restore shift', exact: true }).click();
    await expect(verdict).toContainText('$180 left');
    await page.locator('.reset').click();
    await expect(verdict).toContainText('$90 left');
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  test('payment timing, price precision, shortfall before a deposit, ledger and narrow layouts', async ({ page }) => {
    const price = page.getByLabel('Purchase price');
    const verdict = page.locator('.pd-verdict');
    await price.fill('90.01');
    await expect(verdict).toContainText('$0.01 short');
    await price.fill('999999');
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.pd-edit summary').click();
    await page.getByLabel('Shift pay date').selectOption('4');
    await expect(verdict).toContainText('$60 short');
    await expect(page.locator('.pd-chart-top')).toContainText('$90');
    await page.getByLabel('Shift pay date').selectOption('5');
    await expect(verdict).toContainText('$90 short');
    await expect(page.locator('.pd-excluded')).toContainText('excluded');
    await page.getByLabel('Next payday').selectOption('14');
    await page.getByLabel('Balance today').fill('20.25');
    await expect(page.locator('.pd-recovery')).toContainText('Even with essentials only');
    await page.locator('.pd-ledger summary').click();
    await expect(page.locator('.pd-ledger article')).toHaveCount(14);
    await expect(page.locator('.pd-ledger')).toContainText('42 fictional days');
    for (const width of [1360, 1024, 840, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.locator('footer').scrollIntoViewIfNeeded();
    await page.locator('.pd-pinned').click();
    await expect(verdict).toBeInViewport();
  });
});
