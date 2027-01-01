import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { audit, check, SHOTS } from './audit';
import { E2E } from './config';
import { logIn, newPerson } from './helpers';
import { pdf } from '../fixtures';

const picture = (colour: string) =>
  sharp({ create: { width: 800, height: 1200, channels: 3, background: colour } }).jpeg().toBuffer();

test('covers and search', async ({ browser }) => {
  test.setTimeout(420_000);
  mkdirSync(SHOTS, { recursive: true });
  const errors: string[] = [];
  const problems: string[] = [];
  const admin = await newPerson(browser, errors);
  const host = await newPerson(browser, errors);
  const page = admin.page;
  await logIn(page, E2E.admin.email, E2E.admin.newPassword);
  await expect(page).toHaveURL(/\/dashboard$/);

  await test.step('a new book takes its PDF’s first page, then a picture, then the design', async () => {
    await page.goto('/admin/books/new');
    await page.getByLabel('Title', { exact: true }).fill('Café Nocturne');
    await page.getByLabel('Author', { exact: true }).fill('Ève Marchand');
    await page.getByLabel('Description').fill('A short book for checking covers.');
    await page.getByLabel('Rights basis').selectOption('own_work');
    await page.getByLabel(/Book file/).setInputFiles({ name: 'night.pdf', mimeType: 'application/pdf', buffer: pdf(2) });
    await page.getByRole('button', { name: 'Use the PDF’s first page' }).click();
    await expect(page.getByRole('img', { name: 'Preview of the new cover' })).toBeVisible();
    await page.getByLabel(/I confirm/).check();
    await check(page, 'cover-new-book', problems);
    await page.getByRole('button', { name: 'Save book' }).click();
    await expect(page.getByText('Current file: night.pdf')).toBeVisible();
    const saved = page.getByRole('group', { name: 'Cover' }).getByRole('img');
    await expect(saved).toHaveAttribute('src', /\/api\/covers\//);
    const first = await saved.getAttribute('src');

    await page.getByLabel('Choose a cover picture').setInputFiles({ name: 'c.jpg', mimeType: 'image/jpeg', buffer: await picture('#7a1f2b') });
    await page.getByLabel(/I confirm/).check();
    await page.getByRole('button', { name: 'Save book' }).click();
    const done = page.getByText('Save to keep this change.');
    await expect(done).toBeHidden();
    await expect(saved).not.toHaveAttribute('src', first!);
    await expect.poll(() => saved.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600);

    await page.getByRole('button', { name: 'Use designed cover' }).click();
    await page.getByRole('button', { name: 'Save book' }).click();
    await expect(done).toBeHidden();
    await expect(page.getByRole('img', { name: 'Cover of Café Nocturne' })).not.toHaveAttribute('src', /.*/);
  });

  await test.step('searching as you type, with the search in the address', async () => {
    await page.goto('/admin/books');
    await page.getByLabel('Search by title or author').pressSequentially('cafe noct');
    await expect(page).toHaveURL(/\?q=cafe\+noct$/);
    await expect(page.getByRole('status')).toHaveText('1 book');
    await page.reload();
    await expect(page.getByLabel('Search by title or author')).toHaveValue('cafe noct');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL(/\/admin\/books$/);

    await page.goto('/admin/members');
    await page.getByLabel('Search by name or email').fill('ada');
    await expect(page).toHaveURL(/\?q=ada$/);
    await page.getByRole('link', { name: 'View Ada' }).click();
    await page.waitForURL(/members\/.+/);
    await page.goBack();
    await expect(page.getByLabel('Search by name or email')).toHaveValue('ada');

    // An email address is searched for without ever being put in the page address.
    await page.getByLabel('Search by name or email').fill('ada@example');
    await expect(page).toHaveURL(/\?e=1$/);
    await expect(page.getByRole('status')).toHaveText('1 member');
    await page.reload();
    await expect(page.getByLabel('Search by name or email')).toHaveValue('ada@example');
    await page.getByLabel('Search by name or email').fill('nobody at all');
    await expect(page.getByText('No member matches.')).toBeVisible();
  });

  await test.step('a Host changes a book’s cover', async () => {
    await logIn(host.page, 'hana@example.test', 'hana-password-1');
    await expect(host.page).toHaveURL(/\/dashboard$/);
    await host.page.goto('/clubs');
    await host.page.getByRole('link', { name: 'The Lantern Circle' }).click();
    await host.page.getByLabel('Search your books').fill('lamp');
    await expect(host.page).toHaveURL(/bq=lamp/);
    await host.page.getByRole('link', { name: 'Edit The Lamp in the Window' }).click();
    // The club page has its own (folded away) cover field, so wait for the new page.
    await expect(host.page.getByRole('heading', { name: 'Edit The Lamp in the Window' })).toBeVisible();
    await host.page.getByLabel('Choose a cover picture').setInputFiles({ name: 'c.jpg', mimeType: 'image/jpeg', buffer: await picture('#1f4d3a') });
    await host.page.getByLabel(/I confirm/).check();
    await host.page.getByRole('button', { name: 'Save book' }).click();
    await expect(host.page.getByRole('group', { name: 'Cover' }).getByRole('img')).toHaveAttribute('src', /\/api\/covers\//);
    await check(host.page, 'club-edit-book', problems);
  });

  for (const scheme of ['light', 'dark'] as const) {
    for (const person of [admin, host]) await person.page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    for (const [name, url] of [
      ['members', '/admin/members'], ['books', '/admin/books?kind=all'], ['groups', '/admin/groups'], ['clubs', '/admin/clubs'],
      ['reports', '/admin/reports?status=resolved'], ['audit', '/admin/audit'],
    ] as const) {
      await audit(page, `search-${scheme}-${name}`, url, problems);
    }
    await host.page.goto('/clubs');
    await host.page.getByRole('link', { name: 'The Lantern Circle' }).click();
    await host.page.waitForURL(/clubs\/.+/);
    await audit(host.page, `search-${scheme}-club-host`, host.page.url(), problems);
  }

  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});
