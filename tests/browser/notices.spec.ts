import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: false }).click();
const sums = (page: Page) => page.locator('.compare dd');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('No notices yet.')).toBeVisible();
});

test('repeated notices count once', async ({ page }) => {
  await press(page, 'The same notice, three times');
  await expect(sums(page)).toHaveText(['$40.00', '$40.00', '$120.00']);
  await expect(page.getByText('Repeated', { exact: true })).toHaveCount(2);
  await press(page, 'Two notices, same money');
  await expect(sums(page)).toHaveText(['$58.50', '$58.50', '$157.00']);
  await expect(page.getByText('Our books match the gateway.')).toBeVisible();
});

test('a refund that comes first is kept until its payment arrives', async ({ page }) => {
  await press(page, 'The refund comes first');
  await expect(page.getByText('Kept aside')).toBeVisible();
  await expect(page.getByText('One payment is still on the way.', { exact: false })).toBeVisible();
  await press(page, 'Let the payment notice arrive');
  await expect(sums(page)).toHaveText(['$30.00', '$30.00', '$30.00']);
  await expect(page.getByRole('button', { name: 'Let the payment notice arrive' })).toHaveCount(0);
});

test('a forged notice is refused, and everything at once still adds up', async ({ page }) => {
  await press(page, 'Somebody changes the amount');
  await expect(page.getByText('The signature is wrong.')).toBeVisible();
  await press(page, 'Everything at once');
  await expect(page.locator('.slip')).toHaveCount(3);
  await expect(page.getByText('Our books match the gateway.')).toBeVisible();
  await expect(page.locator('.compare')).toBeInViewport({ ratio: 0.9 });
});

test('the result stays after a reload, until starting over', async ({ page }) => {
  await press(page, 'One payment');
  await expect(page.locator('.slip')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.slip')).toHaveCount(1);
  await press(page, 'Start over');
  await expect(page.getByText('No notices yet.')).toBeVisible();
});

test('quick presses are all sent', async ({ page }) => {
  await page.getByRole('button', { name: 'One payment' }).evaluate((button: HTMLButtonElement) => {
    for (let i = 0; i < 3; i++) button.click();
  });
  await expect(page.locator('.slip')).toHaveCount(3);
});

test('works without JavaScript', async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await page.goto('/');
  await press(page, 'One payment');
  await expect(sums(page)).toHaveText(['$40.00', '$40.00', '$40.00']);
});

test('has no accessibility errors, no blocked files and fits the screen', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.reload();
  for (const name of ['The refund comes first', 'Somebody changes the amount', 'Two notices, same money']) await press(page, name);
  await expect(page.locator('.slip')).toHaveCount(3);
  await page.mouse.move(0, 0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(problems).toEqual([]);
});
