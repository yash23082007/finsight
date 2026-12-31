import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { test, expect } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: true });
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err;
  });
  await page.route('https://**', (route) => route.abort());
});

test('public demo isolates writes, dialogs, tools and navigation', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Explore Demo Workspace').click();
  const requests = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) requests.push(r.url());
  });
  await expect(page.getByLabel('Financial summary')).toBeVisible();
  await button(page, 'Transaction filters').click();
  await expect(page.getByLabel('Transaction type')).toBeVisible();
  await button(page, 'Transactions').click();
  await expect(page.getByLabel('Transaction type')).toHaveCount(0);
  await button(page, 'Add Transaction').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  expect(await dialog.boundingBox()).toMatchObject({ x: 0, y: 0, ...page.viewportSize() });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await button(page, 'Add Transaction').click();
  await dialog.getByLabel('Type').selectOption('Income');
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue('Salary');
  await expect(dialog.getByLabel('Payment Method')).toHaveValue('Net Banking');
  await dialog.getByLabel(/Description/).fill('Example deposit');
  await dialog.getByLabel(/Amount/).fill('120000');
  await button(page, 'Save transaction').click();
  await button(page, 'Amount').click();
  await button(page, 'Amount').click();
  await expect(page.locator('tbody tr').first()).toContainText('Example deposit');
  await button(page, 'Financial Goals').click();
  await button(page, 'Edit').click();
  await dialog.getByLabel('Goal title').fill('New reserve');
  await button(page, 'Save changes').click();
  await expect(page.getByRole('heading', { name: 'New reserve' })).toBeVisible();
  await button(page, 'New Savings Goal').click();
  await page.mouse.click(3, 3);
  await expect(dialog).toHaveCount(0);
  await page.getByLabel('Reduce discretionary spending').press('ArrowRight');
  await expect(page.locator('.live-impact')).toContainText('2,500');
  await button(page, 'Budget Management').click();
  await expect(page.locator('.panel').filter({ hasText: 'Groceries' }).last()).toBeVisible();
  await button(page, 'Reports').click();
  await expect(page.getByText(/Compared with/)).toBeVisible();
  await button(page, 'Overview').click();
  await page.getByText('Review patterns').click();
  await expect(page.getByText(/demoflix · Recurring/)).toBeVisible();
  await page.getByText(/Create a spending/).click();
  const download = page.waitForEvent('download');
  await button(page, 'Download PNG').click();
  expect((await download).suggestedFilename()).toBe('finsight-month.png');
  await page.keyboard.press('Escape');
  expect(requests).toEqual([]);
});

test('local review and persistent rules make no API requests', async ({ page }) => {
  const calls = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) calls.push(r.url());
  });
  await page.goto('/#/local');
  const review = async () => {
    await page.getByLabel('Choose statement').setInputFiles('public/data/sample_transactions.csv');
    await button(page, 'Review locally').click();
  };
  await review();
  await page
    .getByText(/Salary · Edit/)
    .first()
    .click();
  await page.getByRole('dialog').getByLabel('Subcategory').fill('Payroll');
  await page.getByRole('checkbox', { name: /remember/ }).check();
  await button(page, 'Update category').click();
  await page.reload();
  await review();
  await expect(page.getByText(/Salary → Payroll · Edit/).first()).toBeVisible();
  {
    const file = join(tmpdir(), 'statement-' + randomUUID() + '.pdf');
    execFileSync('python', ['../scripts/create_test_statement.py', file]);
    await expect(page.getByText(/Ready offline/)).toBeVisible();
    await page.context().setOffline(true);
    await page.getByLabel('Choose statement').setInputFiles(file);
    await button(page, 'Review locally').click();
    await expect(page.getByRole('alert')).toContainText('PDF password');
    await page.getByLabel(/PDF password/).fill('example');
    await button(page, 'Review locally').click();
    await expect(page.getByText('Balances match')).toBeVisible();
  }
  expect(calls).toEqual([]);
});

test('authentication, real ledger, reports, insights and local import', async ({ page }) => {
  await page.goto('/#/login');
  await page.getByLabel('Email address').fill('invalid');
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await button(page, 'Create an account').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Email address')).toHaveValue('');
  await page.getByLabel('Full name').fill('Example User');
  await page.getByLabel('Email address').fill('user' + Date.now() + '@example.com');
  await page.locator('#password').fill('TemporaryTest123!');
  await button(page, 'Create account').click();
  await expect(button(page, 'Transaction filters')).toBeDisabled();
  await button(page, 'Transactions').click();
  await expect(page.getByText(/Add your first transaction or/)).toBeVisible();
  for (const [type, amount, label] of [
    ['Income', '100000', 'Salary'],
    ['Expense', '2500', 'Market'],
  ]) {
    await button(page, 'Add Transaction').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Type').selectOption(type);
    await dialog.getByLabel(/Description/).fill(label);
    await dialog.getByLabel(/Amount/).fill(amount);
    await button(page, 'Save transaction').click();
    await expect(page.locator('tbody')).toContainText(label);
  }
  await button(page, 'Smart Insights').click();
  await expect(page.locator('.health-score')).toContainText('97.5%');
  await expect(page.locator('.health-score')).toHaveCSS('background-image', /linear-gradient/);
  await button(page, 'Reports').click();
  await expect(page.getByText(/Savings rate/i).first()).toBeVisible();
  await expect(page.getByText(/Compared with/)).toHaveCount(0);
  await button(page, 'Import Data').click();
  await page.getByLabel('Choose statement').setInputFiles('public/data/sample_transactions.csv');
  await button(page, 'Review locally').click();
  page.once('dialog', (d) => d.accept());
  await button(page, 'Save rows to account').click();
  await expect(page.getByText(/Saved [1-9]/)).toBeVisible();
  await page.route('**/api/ai/copilot', (route) =>
    route.fulfill({
      json: { reply: '**Groceries** accounted for **100%**.', tool_called: 'get_category_breakdown' },
    }),
  );
  await button(page, 'AI Financial Analyst').click();
  await page.locator('.chip-btn').first().click();
  await expect(page.locator('.answer strong').first()).toHaveText('Groceries');
  await expect(page.getByText('get_category_breakdown()')).not.toBeVisible();
  await page.getByText('Evidence & calculation').click();
  await expect(page.getByText('get_category_breakdown()')).toBeVisible();
  await button(page, 'Settings').click();
  await expect(page.getByLabel('Current password')).toHaveCSS('border-top-style', 'solid');
  await page.getByText('Privacy Policy', { exact: true }).click();
  await expect(page.locator('.legal-nav .active')).toHaveText('Privacy');
  await button(page, '← Back').click();
  await expect(page.getByLabel('Current password')).toBeVisible();
});

test('shared UPI challenge and discrepancy details work offline without an account', async ({ page }) => {
  const calls = [];
  page.on('request', r => { if (r.url().includes('/api/')) calls.push(r.url()); });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/upi');
  await expect(page.getByLabel('Closing balances')).toContainText('₹60,085');
  await page.context().setOffline(true);
  await button(page, '₹420').click();
  await expect(page.getByText(/too much/)).toBeVisible();
  await button(page, '₹85').click();
  await expect(page.getByText('Balances match')).toBeVisible();
  await expect(page.getByText(/₹0 difference/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await button(page, 'Try again').click();
  await page.context().setOffline(false);
  await page.getByText('Check your own statement').click();
  await page.getByLabel('Choose statement').setInputFiles({
    name: 'footer.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Date,Narration,Debit,Credit,Balance\n01/01/26,Pay,,1000,1000\n02/01/26,Tea,85,,915\nClosing Balance 900'),
  });
  await button(page, 'Review locally').click();
  await expect(page.getByText('First difference at Closing balance')).toBeVisible();
  await expect(page.getByText(/Expected ₹915.00/)).toBeVisible();
  expect(calls).toEqual([]);
});

test('narrow screens and navigation', async ({ page }) => {
  await page.goto('/');
  const checkWidth = async () => {
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect.soft(size[0]).toBeLessThanOrEqual(size[1]);
  };
  const capture = async (name) => {
    if (process.env.FS_SHOTS) await page.screenshot({ path: process.env.FS_SHOTS + '/' + name + '.png' });
  };
  await capture('home');
  await page.setViewportSize({ width: 375, height: 812 });
  await checkWidth();
  await capture('mobile');
  await button(page, 'Explore Demo Workspace').click();
  await expect(page.getByLabel('Financial summary')).toBeVisible();
  await checkWidth();
  await capture('mobileDash');
  for (const [name, target] of [
    ['Transactions', 'table'],
    ['Financial Goals', '.live-impact'],
    ['Import Data', '.drop-area'],
  ]) {
    await button(page, 'Open navigation').click();
    await button(page, name).click();
    await expect(page.locator(target).first()).toBeVisible();
    await checkWidth();
    await capture(name);
  }
  await page.setViewportSize({ width: 1320, height: 900 });
  await button(page, 'Overview').click();
  await expect(page.getByLabel('Financial summary')).toBeVisible();
  await expect(page.locator('.recharts-pie-sector').first()).toBeVisible();
  await capture('dash');
});
