import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { audit, check, SHOTS } from './audit';
import { E2E } from './config';
import { logIn, newPerson } from './helpers';
import { pdf, zip } from '../fixtures';

const text = (name: string, content = `${name}\n\nWords to read.`) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) });

async function dracula() {
  const opf =
    '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>The Vampire of Whitby</dc:title><dc:creator>Stoker, Bram</dc:creator><dc:subject>Vampires</dc:subject><dc:subject>Horror tales</dc:subject></metadata>' +
    '<manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>';
  const buffer = await zip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>'],
    ['content.opf', opf],
    ['c.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>One</h1><p>Words.</p></body></html>'],
  ]);
  return { name: 'pg345.epub', mimeType: 'application/epub+zip', buffer };
}

test('importing 100 books at once', async ({ browser }) => {
  test.setTimeout(600_000);
  mkdirSync(SHOTS, { recursive: true });
  const errors: string[] = [];
  const problems: string[] = [];
  const admin = await newPerson(browser, errors);
  const { page, context } = admin;
  await logIn(page, E2E.admin.email, E2E.admin.newPassword);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/admin/books/import');
  const row = (title: string) => page.getByRole('listitem', { name: title, exact: true });
  const saveButton = page.getByRole('button', { name: /^Save \d+ books? as drafts$/ });

  await test.step('a pasted list is looked up and duplicates are flagged', async () => {
    await page.getByLabel('Or paste titles, one on each line').fill('Middlemarch\nFrankenstien - Mary Shelley');
    await page.getByRole('button', { name: 'Add these titles' }).click();
    await expect(row('Middlemarch').getByLabel('Author')).toHaveValue('George Eliot');
    await expect(row('Middlemarch')).toContainText('first published 1871. That is only a hint');
    await expect(row('Middlemarch').getByLabel('Genre').locator('option:checked')).toHaveText('Romance');
    await expect(row('Middlemarch').getByLabel('File and rights')).toBeDisabled();
    await expect(row('Frankenstien')).toContainText('Likely duplicate of “Frankenstein”');
    await page.getByRole('button', { name: 'Skip likely duplicates (1)' }).click();
    await expect(row('Frankenstien').getByLabel('Skip')).toBeChecked();
  });

  await test.step('files say who they are', async () => {
    await page.getByLabel('Book files (EPUB, PDF or TXT)').setInputFiles([
      await dracula(),
      { name: 'A Pamphlet - Library Staff.pdf', mimeType: 'application/pdf', buffer: pdf(1) },
      text('etext99.txt', 'Title: The Salt Road\nAuthor: Nora Field\n\nWords to read.'),
      { name: 'Broken Book - Some One.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is not a PDF') },
    ]);
    await expect(row('The Vampire of Whitby').getByLabel('Author')).toHaveValue('Bram Stoker');
    await expect(row('The Vampire of Whitby').getByLabel('Genre').locator('option:checked')).toHaveText('Gothic');
    await expect(row('A Pamphlet').getByLabel('Author')).toHaveValue('Library Staff');
    await expect(row('The Salt Road').getByLabel('Author')).toHaveValue('Nora Field');
    await expect(row('The Salt Road')).toContainText('Uncertain guess: please check');
    for (const title of ['The Vampire of Whitby', 'The Salt Road', 'Broken Book']) {
      await expect(row(title).getByLabel('File and rights')).toHaveValue('no_file');
    }
  });

  await test.step('the review list works at every width in both themes', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await check(page, `import-${scheme}`, problems);
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await test.step('a hundred books, with genres set together and rights one at a time', async () => {
    await page.getByLabel('Book files (EPUB, PDF or TXT)').setInputFiles(
      Array.from({ length: 95 }, (_, i) => text(`Bulk Volume ${i + 1} - Ann Archivist.txt`)),
    );
    await expect(page.getByRole('list', { name: 'Books to import' }).getByRole('listitem')).toHaveCount(101);
    await expect(saveButton).toHaveText('Save 100 books as drafts');
    await page.getByLabel('Select every book').check();
    await page.getByLabel('Genre for selected books').selectOption({ label: 'Poetry' });
    await page.getByRole('button', { name: 'Set genre' }).click();
    await expect(row('Bulk Volume 95').getByLabel('Genre').locator('option:checked')).toHaveText('Poetry');
    // Selecting everything chooses no rights for anything.
    await expect(row('Bulk Volume 95').getByLabel('File and rights')).toHaveValue('no_file');
    await page.getByLabel('Select every book').uncheck();
    await row('The Vampire of Whitby').getByLabel('File and rights').selectOption('public_domain');
    await row('The Salt Road').getByLabel('File and rights').selectOption('own_work');
    await row('Broken Book').getByLabel('File and rights').selectOption('licensed');
    await row('Bulk Volume 1').getByLabel('File and rights').selectOption('own_work');
  });

  await test.step('it carries on after losing the connection, and one bad file stops nothing', async () => {
    let dropped = 0;
    // One upload is cut off on the way to storage.
    await page.route('**/storage/v1/**', (route) =>
      route.request().method() === 'PUT' && dropped++ === 0 ? route.abort('internetdisconnected') : route.fallback(),
    );
    await context.setOffline(true);
    await saveButton.click();
    await expect(page.getByText('Waiting for the connection.')).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText('99 books saved as drafts.')).toBeVisible({ timeout: 240_000 });
    await expect(page.getByText('1 book could not be finished.')).toBeVisible();
    expect(dropped).toBeGreaterThan(1);
    await expect(row('Broken Book').getByRole('alert')).toContainText('the content is not that type');
    await expect(row('The Salt Road')).toContainText('Saved as a draft, with its file.');
    await expect(row('Middlemarch')).toContainText('Saved as a draft.');
    await page.unrouteAll();
    // The failed one is left out, so that leaving the page does not ask about it.
    await row('Broken Book').getByLabel('Skip').check();
  });

  await test.step('only the drafts that were ticked are activated', async () => {
    await page.getByRole('link', { name: 'Check and activate drafts' }).click();
    await expect(page.getByRole('heading', { name: 'Drafts', level: 1 })).toBeVisible();
    await expect(row('Bulk Volume 95')).toContainText('Details only');
    await expect(row('Broken Book')).toContainText('File not uploaded yet');
    await expect(row('The Vampire of Whitby')).toContainText('EPUB file');
    for (const title of ['Middlemarch', 'The Salt Road']) await row(title).getByLabel('Checked').check();
    await page.getByRole('button', { name: 'Activate 2 checked books' }).click();
    await expect(page.getByText('2 books activated.')).toBeVisible();
    await expect(row('Middlemarch')).toHaveCount(0);
    await expect(row('Bulk Volume 95')).toHaveCount(1);
    await expect(row('Frankenstien')).toHaveCount(0);
  });

  await test.step('the drafts and the book list work at every width in both themes', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await audit(page, `drafts-${scheme}`, '/admin/books/drafts', problems);
      await audit(page, `books-imported-${scheme}`, '/admin/books?q=middlemarch', problems);
    }
  });

  expect(problems).toEqual([]);
  // The two requests cut off on purpose are the only errors allowed.
  expect(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e))).toEqual([]);
});
