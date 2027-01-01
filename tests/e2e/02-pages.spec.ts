import { mkdirSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from './config';
import { logIn, watchErrors } from './helpers';
import { pdf } from '../fixtures';

// Every page at phone, tablet and desktop width: no sideways scrolling, no small tap targets,
// no console errors and no automatically detectable accessibility failures.
const WIDTHS = [360, 768, 1280];
const shots = path.join(process.cwd(), 'test-results', 'pages');

async function audit(page: Page, name: string, url: string, problems: string[]) {
  await page.goto(url);
  await page.waitForLoadState('load');
  await page.waitForTimeout(700);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150);
    const found = await page.evaluate(() => {
      const issues: string[] = [];
      const extra = document.documentElement.scrollWidth - window.innerWidth;
      if (extra > 1) issues.push(`scrolls sideways by ${extra}px`);
      for (const el of document.querySelectorAll('button, select, textarea, input:not([type=hidden]), a.btn, a.linkish, summary, nav a')) {
        // A checkbox or radio is tapped through its label.
        const target = el.matches('[type=checkbox], [type=radio]') ? (el.closest('label') ?? el) : el;
        const box = target.getBoundingClientRect();
        if (!box.width || !box.height || el.closest('.sr-only') || el.classList.contains('sr-only')) continue;
        if (box.height < 43.5 || box.width < 43.5) {
          issues.push(`small target ${Math.round(box.width)}x${Math.round(box.height)}: ${el.outerHTML.slice(0, 80)}`);
        }
      }
      return issues;
    });
    problems.push(...found.map((issue) => `${name} @${width}: ${issue}`));
    await page.screenshot({ path: path.join(shots, `${name}-${width}.png`), fullPage: true });
  }
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  for (const v of results.violations) problems.push(`${name} axe ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(' | ')}`);
}

test('every page works at every width', async ({ browser }) => {
  test.setTimeout(600_000);
  mkdirSync(shots, { recursive: true });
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
    .poll(() => admin.locator('canvas').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v < 100)))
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

  const newcomer = await open();
  await newcomer.goto('/signup');
  await newcomer.getByLabel('Name').fill('Nia');
  await newcomer.getByLabel('Email').fill('nia@example.test');
  await newcomer.getByLabel('Password').fill('nia-password-1');
  await newcomer.getByRole('button', { name: 'Create account' }).click();
  await expect(newcomer).toHaveURL(/\/onboarding$/);
  await audit(newcomer, 'onboarding', '/onboarding', problems);

  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});
