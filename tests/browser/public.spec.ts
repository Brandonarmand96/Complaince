import { expect, test } from '@playwright/test';

/** Pages for people who are not signed in. The API answers from here, so these need no database. */
test.beforeEach(async ({ page }) => { await page.route('**/auth/refresh', route => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'Sign in.' } } })); });
const fits = async (page: import('@playwright/test').Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test('public pages open, fit the screen and lead to each other', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prove a control once. Use it everywhere.');
  await fits(page);
  for (const [path, title] of [['/pricing', 'Choose how you run it'], ['/documentation', 'Documentation'], ['/documentation/install', 'Install and run'], ['/register', 'Create your workspace'], ['/forgot-password', 'Reset your password'], ['/reset-password', 'This link does not work'], ['/accept-invitation', 'This invitation does not work']]) {
    await page.goto(path); await expect(page.getByRole('heading', { level: 1 })).toHaveText(title); await fits(page);
  }
});
test('the guides can be searched', async ({ page }) => {
  await page.goto('/documentation');
  await page.getByLabel('Search the documentation').fill('spreadsheet');
  await page.getByRole('link', { name: /Import a spreadsheet/ }).click();
  await expect(page).toHaveURL('/documentation/import');
});
test('a private page asks people to sign in and remembers where they were going', async ({ page }) => {
  await page.goto('/risks?status=OPEN');
  await expect(page).toHaveURL(/\/login\?next=%2Frisks%3Fstatus%3DOPEN/);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Fill this in.')).toHaveCount(2);
  await expect(page.getByLabel('Email')).toBeFocused();
});
test('a wrong password is explained', async ({ page }) => {
  await page.route('**/auth/login', route => route.fulfill({ status: 401, json: { error: { code: 'INVALID_CREDENTIALS', message: 'The email or password is incorrect.' } } }));
  await page.goto('/login');
  await page.getByLabel('Email').fill('someone@example.test'); await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('The email or password is incorrect.');
});
