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
  await page.goto('http://127.0.0.1:5181/');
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
