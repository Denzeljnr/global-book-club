import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { audit, SHOTS } from './audit';
import { E2E } from './config';
import { logIn, watchErrors } from './helpers';
import { pdf } from '../fixtures';

test('every page works at every width', async ({ browser }) => {
  test.setTimeout(600_000);
  mkdirSync(SHOTS, { recursive: true });
  const problems: string[] = [];
  const errors: string[] = [];
  const open = async () => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    watchErrors(page, errors);
    return page;
  };

  const visitor = await open();
  for (const [name, url] of [
    ['landing', '/'], ['signup', '/signup'], ['login', '/login'], ['forgot', '/forgot-password'],
    ['reset', '/reset-password#token'], ['privacy', '/privacy'], ['guidelines', '/guidelines'],
  ] as const) await audit(visitor, name, url, problems);
  const missing = await visitor.goto('/nowhere');
  expect(missing!.status()).toBe(404);
  errors.length = 0; // the expected 404 above
  await audit(visitor, 'not-found', '/nowhere', problems);

  const admin = await open();
  await logIn(admin, E2E.admin.email, E2E.admin.newPassword);
  await expect(admin).toHaveURL(/\/dashboard$/);

  // A PDF, uploaded through the real form, covers the upload screens and the PDF reader.
  await admin.goto('/admin/books/new');
  await admin.getByLabel('Title').fill('A Test Pamphlet');
  await admin.getByLabel('Author').fill('Library Staff');
  await admin.getByLabel('Genre').selectOption({ label: 'Poetry' });
  await admin.getByLabel('Description').fill('Two pages for checking the PDF reader.');
  await admin.getByLabel('Rights basis').selectOption('own_work');
  await admin.getByLabel(/Book file/).setInputFiles({ name: 'pamphlet.pdf', mimeType: 'application/pdf', buffer: pdf(2) });
  await admin.getByLabel(/I confirm/).check();
  await admin.getByRole('button', { name: 'Save book' }).click();
  await expect(admin.getByText('Current file: pamphlet.pdf')).toBeVisible();
  const pamphlet = admin.url().split('/').pop()!;
  await admin.goto(`/read/${pamphlet}`);
  await expect(admin.getByLabel('Page', { exact: false }).first()).toBeVisible();
  await expect(admin.getByText('of 2')).toBeVisible();
  await expect
    .poll(() => admin.locator('canvas[role="img"]').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v < 100)))
    .toBe(true);
  await audit(admin, 'reader-pdf', `/read/${pamphlet}`, problems);

  for (const [name, url] of [
    ['admin', '/admin'], ['admin-books', '/admin/books'], ['admin-book-new', '/admin/books/new'],
    ['admin-book', `/admin/books/${pamphlet}`], ['admin-members', '/admin/members'], ['admin-groups', '/admin/groups'],
    ['admin-reports', '/admin/reports'], ['admin-cycles', '/admin/cycles'],
  ] as const) await audit(admin, name, url, problems);
  await admin.goto('/admin/members');
  await admin.getByRole('link', { name: /Ada/ }).click();
  await admin.waitForURL(/members\/.+/);
  await audit(admin, 'admin-member', admin.url(), problems);
  await admin.goto('/admin/groups');
  await admin.locator('a[href^="/admin/groups/"]').first().click();
  await admin.waitForURL(/groups\/.+/);
  await audit(admin, 'admin-group', admin.url(), problems);

  const member = await open();
  await logIn(member, 'ada@example.test', 'ada-password-1');
  await expect(member).toHaveURL(/\/dashboard$/);
  await audit(member, 'dashboard', '/dashboard', problems);
  await audit(member, 'discussions', '/discussion', problems);
  await audit(member, 'profile', '/profile', problems);
  await member.goto('/dashboard');
  const chat = (await member.getByRole('link', { name: /Join discussion/ }).getAttribute('href'))!;
  await audit(member, 'chat', chat, problems);
  await member.goto('/dashboard');
  const read = (await member.getByRole('link', { name: 'Read', exact: true }).getAttribute('href'))!;
  await audit(member, 'reader', read, problems);

  // Replacing Ada's book with a PDF: words can be selected on the page and quoted.
  await admin.goto(`/admin/books/${read.split('/').pop()}`);
  await admin.getByLabel(/Book file/).setInputFiles({ name: 'replacement.pdf', mimeType: 'application/pdf', buffer: pdf(2) });
  await admin.getByLabel(/I confirm/).check();
  await admin.getByRole('button', { name: /^(Save|Upload|Replace)/ }).first().click();
  await expect(admin.getByText('Current file: replacement.pdf')).toBeVisible();
  await member.goto(read);
  const words = member.locator('.textLayer span', { hasText: 'test book' }).first();
  await words.waitFor();
  await words.evaluate((span) => {
    const range = document.createRange();
    range.selectNodeContents(span);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await member.getByRole('button', { name: 'Discuss', exact: true }).click();
  const dock = member.getByRole('complementary', { name: 'Group discussion' });
  await dock.getByRole('button', { name: 'Send' }).click();
  await expect(dock.locator('figure.passage-quote')).toContainText('Page 1');
  await expect(member.locator('.textLayer .passage-mark').first()).toBeVisible();
  await audit(member, 'reader-pdf-quoted', read, problems);

  const newcomer = await open();
  await newcomer.goto('/signup');
  await newcomer.getByLabel('Name').fill('Nia');
  await newcomer.getByLabel('Email').fill('nia@example.test');
  await newcomer.getByLabel('Password').fill('nia-password-1');
  await newcomer.getByRole('button', { name: 'Create account' }).click();
  await expect(newcomer).toHaveURL(/\/onboarding$/);
  await audit(newcomer, 'onboarding', '/onboarding', problems);

  // Evening mode, following the device: the same checks, including contrast.
  for (const page of [visitor, member, admin]) await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await audit(visitor, 'dark-landing', '/', problems);
  await audit(visitor, 'dark-signup', '/signup', problems);
  for (const [name, url] of [['dashboard', '/dashboard'], ['discussions', '/discussion'], ['profile', '/profile'], ['chat', chat], ['reader', read]] as const) {
    await audit(member, `dark-${name}`, url, problems);
  }
  await audit(admin, 'dark-admin', '/admin', problems);
  await audit(admin, 'dark-admin-reports', '/admin/reports', problems);

  // Choosing a theme overrides the device, and the server draws it first time.
  await visitor.goto('/');
  await visitor.getByLabel('Colours').selectOption('light');
  await visitor.reload();
  await expect(visitor.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await visitor.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(233, 235, 230)');

  // Installable: a manifest whose icons exist.
  const manifest = await (await visitor.request.get('/manifest.webmanifest')).json();
  for (const icon of manifest.icons) expect((await visitor.request.get(icon.src)).status()).toBe(200);

  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});
