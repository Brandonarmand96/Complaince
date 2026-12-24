import { createHmac, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

/** Real work in a new workspace, against a running API. `npm run test:browser` starts one when a test database is set. */
test.skip(!process.env.E2E_STATE, 'Set TEST_DATABASE_URL and TEST_REDIS_URL to run these.');
test.skip(({ isMobile }) => isMobile, 'The same work, once.');
test.describe.configure({ mode: 'serial' });
const PASSWORD = 'correct horse battery staple 9', email = `owner.${randomUUID()}@example.test`;
let page: Page; const crashes: string[] = [];
test.beforeAll(async ({ browser }) => { page = await browser.newPage(); page.on('pageerror', error => crashes.push(error.message)); });
test.afterEach(async ({}, info) => { if (info.status !== info.expectedStatus) await page.screenshot({ path: info.outputPath('page.png'), fullPage: true }); });
test.afterAll(async () => { await page.close(); expect(crashes).toEqual([]); });
const title = (text: string | RegExp) => expect(page.getByRole('heading', { level: 1 })).toHaveText(text);
const press = (name: string | RegExp, exact = true) => page.getByRole('button', { name, exact }).first().click();
const said = (text: string) => expect(page.locator('.toasts')).toContainText(text);
const dialog = () => page.getByRole('dialog');
const pick = async (label: string | RegExp, text: string) => { await page.getByRole('combobox', { name: label }).fill(text); await page.getByRole('option', { name: new RegExp(text) }).first().click(); };

test('creates a workspace', async () => {
  await page.goto('/register');
  await page.getByLabel('Your name').fill('Noor Bakker'); await page.getByLabel('Organization').fill('Lakeside Clinic'); await page.getByLabel('Work email').fill(email); await page.getByLabel('Password').fill(PASSWORD);
  await press('Create workspace');
  await title('Check your email');
  await page.getByRole('link', { name: 'Go to ComplyOS' }).click();
  await expect(page).toHaveURL('/dashboard');
});
test('sets the organization up', async () => {
  await page.goto('/settings/business-units/new');
  await page.getByLabel('Name').fill('Patient care'); await page.getByLabel('Kind').selectOption('DIVISION'); await press('Add'); await title('Patient care');
  await page.goto('/settings/departments/new');
  await page.getByLabel('Name').fill('Information security'); await pick(/Business unit/, 'Patient care'); await pick(/Lead/, 'Noor'); await press('Add'); await title('Information security');
  await page.goto('/settings/locations/new');
  await page.getByLabel('Name', { exact: true }).fill('Lakeside'); await page.getByLabel('Address', { exact: true }).fill('Main street 1'); await page.getByLabel('City').fill('Utrecht'); await page.getByLabel('Country').selectOption('NL'); await press('Add'); await title('Lakeside');
  await page.goto('/settings');
  await page.getByLabel('Date format').selectOption('DD/MM/YYYY'); await press('Save changes'); await said('Settings saved');
});
test('records a control, a risk and a task, and finishes the task', async () => {
  await page.goto('/controls/new');
  await page.getByLabel(/^Reference/).fill('AC-02'); await page.getByLabel('Name', { exact: true }).fill('Privileged access review'); await page.getByLabel('What it should achieve').fill('Review privileged accounts every quarter.');
  await page.getByLabel('Kind').selectOption('PREVENTIVE'); await page.getByLabel('How often').selectOption('QUARTERLY'); await page.getByLabel('Category').fill('Access'); await press('Create control'); await title(/AC-02 Privileged access review/);
  await page.goto('/risks/new');
  await page.getByLabel('Reference').fill('R-1'); await page.getByLabel('Title').fill('Lost laptop'); await page.getByLabel('What could happen?').fill('Patient records leak.'); await page.getByLabel('Why could it happen?').fill('Disks are not encrypted.');
  await page.getByLabel('Likelihood', { exact: true }).selectOption({ label: '4, Likely' }); await page.getByLabel('Impact', { exact: true }).selectOption({ label: '5, Severe' }); await page.getByLabel('Likelihood now').selectOption({ label: '2, Unlikely' }); await page.getByLabel('Impact now').selectOption({ label: '5, Severe' });
  await press('Record risk'); await title(/Lost laptop/);
  await page.goto('/tasks/new');
  await page.getByLabel('What needs doing?').fill('Encrypt the laptops'); await press('Add task'); await title(/Encrypt the laptops/);
  await press('Mark as done'); await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible();
});
test('writes a policy and warns before leaving unsaved text', async () => {
  await page.goto('/policies/new');
  await page.getByLabel('Number').fill('ISP-1'); await page.getByLabel('Title').fill('Clean desk policy'); await page.getByLabel('Category').fill('Security'); await press('Create and write');
  await page.locator('[contenteditable=true]').click(); await page.keyboard.type('Leave nothing on your desk.');
  await page.getByRole('link', { name: 'Home', exact: true }).click(); await press('Stay here');
  await press('Save draft'); await said('Draft saved');
  await page.reload(); await expect(page.locator('[contenteditable=true]')).toContainText('Leave nothing on your desk.');
});
test('imports a spreadsheet, skipping what is wrong in it', async () => {
  await page.goto('/imports?target=ASSET');
  const [template] = await Promise.all([page.waitForEvent('download'), press('Download a template')]);
  const { readFileSync } = await import('node:fs'), text = readFileSync((await template.path())!, 'utf8').replace(/^\uFEFF/, ''), [head, example] = text.split('\r\n');
  const mine = example.replace(/"owner@[^"]*"|"[^"]+@[^"]+"/, `"${email}"`), broken = mine.replace(/^"[^"]*"/, '""');
  await page.locator('input[type=file]').setInputFiles({ name: 'assets.csv', mimeType: 'text/csv', buffer: Buffer.from(`${head}\r\n${mine}\r\n${broken}\r\n`) });
  await expect(page.getByRole('heading', { name: '1 of 2 rows are ready' })).toBeVisible();
  await press('Import 1 row'); await expect(page.getByRole('heading', { name: '1 record added' })).toBeVisible({ timeout: 20_000 });
});
test('makes a report and downloads it', async () => {
  await page.goto('/reports'); await press('Create Risk register');
  const ready = page.getByRole('button', { name: 'Download' }); await expect(ready).toBeVisible({ timeout: 25_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), ready.click()]); expect(file.suggestedFilename()).toMatch(/risk-register.*\.pdf$/);
});
test('adds a workflow, a role and an invitation', async () => {
  await page.goto('/settings/workflows'); await press('New workflow');
  await dialog().getByLabel('Name').fill('Big risks'); await dialog().getByLabel('When', { exact: true }).selectOption('RISK_ACCEPTANCE'); await dialog().getByLabel(/score is at least/).fill('10'); await pick(/Then ask/, 'Noor'); await dialog().getByLabel(/Days to answer/).fill('3');
  await press('Create workflow'); await expect(page.getByRole('heading', { name: 'Big risks' })).toBeVisible(); await expect(page.getByText('Score is 10 or more')).toBeVisible();
  await press('Turn off'); await said('Workflow turned off');
  await page.goto('/settings/roles'); await press('Copy this role'); await dialog().getByLabel('Name').fill('Quality manager'); await dialog().getByRole('button', { name: 'Create role' }).click(); await said('Role created');
  await page.goto('/settings/users/invite'); await page.getByLabel('Email').fill('colleague@example.test'); await page.getByRole('radio', { name: /Quality manager/ }).check(); await press('Send invitation'); await expect(page.getByText('colleague@example.test')).toBeVisible();
});
test('turns on two-step sign-in and signs in with it', async () => {
  const code = (secret: string, step = 0) => { const bits = [...secret].map(letter => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join(''), key = Buffer.from(bits.match(/.{8}/g)!.map(byte => parseInt(byte, 2))), counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step)); const hash = createHmac('sha1', key).update(counter).digest(), at = hash[19] & 15; return String((hash.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0'); };
  await page.goto('/settings/mfa'); await press('Set it up'); await page.getByText('I can’t scan it').click();
  const secret = (await page.locator('details[open] code').innerText()).replace(/\s/g, '');
  await press('Continue'); await page.getByLabel('Six-digit code').fill(code(secret)); await press('Turn on');
  const recovery = await page.locator('.split li').first().innerText(); await press('I have saved them'); await expect(page.getByText('On', { exact: true })).toBeVisible();
  await press('Sign out'); await page.goto('/login?next=/risks');
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(PASSWORD); await press('Sign in'); await title('Enter your code');
  await press('Use a recovery code instead'); await page.getByLabel('Recovery code').fill(recovery); await press('Continue');
  await expect(page).toHaveURL('/risks'); await expect(page.getByRole('link', { name: /Lost laptop/ })).toBeVisible();
});
