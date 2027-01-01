import { expect, test } from '@playwright/test';
import { E2E } from './config';
import { logIn, newPerson, signUp } from './helpers';

test('a whole month in the club', async ({ browser }) => {
  const errors: string[] = [];
  const admin = await newPerson(browser, errors);
  const ada = await newPerson(browser, errors);
  const ben = await newPerson(browser, errors);
  const cleo = await newPerson(browser, errors);
  const outsider = await newPerson(browser, errors);

  await test.step('1. the admin logs in, changes the initial password and sees the starter books', async () => {
    await logIn(admin.page, E2E.admin.email, E2E.admin.initialPassword);
    await expect(admin.page).toHaveURL(/\/change-password$/);
    await admin.page.getByLabel('Current password').fill(E2E.admin.initialPassword);
    await admin.page.getByLabel('New password').fill(E2E.admin.newPassword);
    await admin.page.getByRole('button', { name: 'Save new password' }).click();
    await expect(admin.page).toHaveURL(/\/dashboard$/);
    await admin.page.goto('/admin/books');
    await expect(admin.page.getByText('24 books')).toBeVisible();
    await expect(admin.page.getByRole('heading', { name: 'Dracula' })).toBeVisible();
  });

  await test.step('2. two members sign up in separate browsers with the same genre', async () => {
    await signUp(ada.page, 'Ada', 'ada@example.test', 'ada-password-1', 'Mystery');
    await signUp(ben.page, 'Ben', 'ben@example.test', 'ben-password-1', 'Mystery');
    await expect(ada.page.getByRole('heading', { name: 'You are on the list' })).toBeVisible();
  });

  await test.step('3. the admin previews and starts the read', async () => {
    await admin.page.goto('/admin/cycles');
    await admin.page.getByRole('button', { name: 'Preview assignments' }).click();
    await expect(admin.page.getByTestId('preview')).toContainText('2 readers, 1 group');
    await admin.page.getByRole('button', { name: "Start this month's read" }).click();
    await admin.page.getByRole('button', { name: /^Yes, start/ }).click();
    await expect(admin.page.getByRole('heading', { name: /^[A-Z][a-z]+ \d{4} is running$/ })).toBeVisible();
  });

  let title = '';
  let groupUrl = '';
  await test.step('both members get the same book and group', async () => {
    await ada.page.reload();
    await ben.page.reload();
    title = await ada.page.locator('#current').innerText();
    await expect(ben.page.locator('#current')).toHaveText(title);
    const link = ada.page.getByRole('link', { name: /Join discussion/ });
    groupUrl = (await link.getAttribute('href'))!;
    await expect(ben.page.getByRole('link', { name: /Join discussion/ })).toHaveAttribute('href', groupUrl);
  });

  await test.step('4. they exchange messages that appear live', async () => {
    await ada.page.goto(groupUrl);
    await ben.page.goto(groupUrl);
    for (const person of [ada, ben]) await expect(person.page.getByTestId('connection')).toHaveText('Connected');
    await ada.page.getByLabel('Message', { exact: true }).fill('Hello Ben, have you started?');
    await ada.page.getByRole('button', { name: 'Send' }).click();
    await expect(ben.page.getByRole('log')).toContainText('Hello Ben, have you started?', { timeout: 5000 });
    await ben.page.getByLabel('Message', { exact: true }).fill('The butler did it');
    await ben.page.getByLabel('Contains a spoiler').check();
    await ben.page.getByLabel('Message', { exact: true }).press('Enter');
    const spoiler = ada.page.getByRole('button', { name: 'Spoiler: tap to show' });
    await expect(spoiler).toBeVisible({ timeout: 5000 });
    await expect(ada.page.getByRole('log')).not.toContainText('The butler did it');
    await spoiler.click();
    await expect(ada.page.getByRole('log')).toContainText('The butler did it');
  });

  await test.step('a dropped connection catches up by itself', async () => {
    await ben.context.setOffline(true);
    await expect(ben.page.getByTestId('connection')).toContainText('Connection lost');
    await ada.page.getByLabel('Message', { exact: true }).fill('Sent while you were away');
    await ada.page.getByRole('button', { name: 'Send' }).click();
    await ben.page.getByLabel('Message', { exact: true }).fill('Written offline');
    await ben.page.getByRole('button', { name: 'Send' }).click();
    await expect(ben.page.getByText('Not sent.')).toBeVisible();
    await ben.context.setOffline(false);
    await expect(ben.page.getByRole('log')).toContainText('Sent while you were away', { timeout: 30_000 });
    await ben.page.getByRole('button', { name: 'Retry' }).click();
    await expect(ada.page.getByRole('log')).toContainText('Written offline');
    await expect(ada.page.getByRole('log').getByText('Written offline')).toHaveCount(1);
  });

  await test.step('5. a third member signs up after the start and is placed at once', async () => {
    await signUp(cleo.page, 'Cleo', 'cleo@example.test', 'cleo-password-1', 'Mystery');
    await expect(cleo.page.locator('#current')).toHaveText(title);
    await expect(cleo.page.getByText('You are reading with 2 others.')).toBeVisible();
  });

  await test.step('6. a member reads, reloads, returns to the same place and downloads', async () => {
    await cleo.page.getByRole('link', { name: 'Read', exact: true }).click();
    const text = cleo.page.getByLabel('Book text');
    await expect(cleo.page.getByTestId('chapter')).toBeVisible();
    const counter = cleo.page.getByText(/^\d+ of \d+$/);
    // Page forward to the first chapter long enough to scroll (the opening pages are short).
    let number = 1;
    for (; number < 12; ) {
      await cleo.page.getByRole('button', { name: 'Next' }).click();
      number += 1;
      await expect(counter).toHaveText(new RegExp(`^${number} of`));
      await expect(cleo.page.getByTestId('chapter')).toBeVisible();
      if (await text.evaluate((el) => el.scrollHeight > el.clientHeight * 3)) break;
    }
    const halfway = new RegExp(`"${number - 1}:0\\.(49|50)\\d*"`);
    const saved = cleo.page.waitForResponse((r) => r.url().endsWith('/progress') && halfway.test(r.request().postData()!));
    await text.evaluate((el) => el.scrollTo(0, (el.scrollHeight - el.clientHeight) * 0.5));
    await saved;
    const place = await text.evaluate((el) => el.scrollTop);
    await cleo.page.reload();
    await expect(counter).toHaveText(new RegExp(`^${number} of`));
    await expect.poll(() => text.evaluate((el) => el.scrollTop)).toBeGreaterThan(place - 40);
    expect(await text.evaluate((el) => el.scrollTop)).toBeLessThan(place + 40);

    await cleo.page.getByRole('button', { name: 'Discussion' }).click();
    await expect(cleo.page.getByRole('complementary', { name: 'Group discussion' })).toContainText('have you started');
    await cleo.page.getByRole('button', { name: 'Close' }).click();

    await cleo.page.goto('/dashboard');
    const download = cleo.page.waitForEvent('download');
    await cleo.page.getByRole('link', { name: 'Download' }).first().click();
    expect((await download).suggestedFilename()).toMatch(/^[A-Za-z0-9_-]+\.epub$/);
  });

  await test.step('7. a member changes their password and logs in with the new one', async () => {
    await cleo.page.goto('/profile');
    await cleo.page.getByLabel('Current password').fill('cleo-password-1');
    await cleo.page.getByLabel('New password').fill('cleo-password-2');
    await cleo.page.getByRole('button', { name: 'Change password' }).click();
    await expect(cleo.page.getByText('Password changed.')).toBeVisible();
    await cleo.page.getByRole('button', { name: 'Log out' }).click();
    await expect(cleo.page).toHaveURL(`${E2E.url}/`);
    await logIn(cleo.page, 'cleo@example.test', 'cleo-password-1');
    await expect(cleo.page.getByRole('alert').filter({ hasText: 'do not match' })).toBeVisible();
    await logIn(cleo.page, 'cleo@example.test', 'cleo-password-2');
    await expect(cleo.page).toHaveURL(/\/dashboard$/);
  });

  await test.step('8. outsiders cannot open the chat, and members cannot open the admin panel', async () => {
    await signUp(outsider.page, 'Olu', 'olu@example.test', 'olu-password-1', 'Poetry');
    const response = await outsider.page.goto(groupUrl);
    expect(response!.status()).toBe(404);
    await expect(outsider.page.getByText('Hello Ben')).toHaveCount(0);
    const api = await outsider.page.request.get(`/api/groups/${groupUrl.split('/').pop()}/messages`);
    expect(api.status()).toBe(404);
    const panel = await ada.page.goto('/admin');
    expect(panel!.status()).toBe(404);
    const start = await ada.page.request.post('/api/admin/cycles/start', { headers: { origin: E2E.url } });
    expect(start.status()).toBe(403);
  });

  await test.step('9. the admin ends the read; chat is read-only, history and rating appear', async () => {
    await ada.page.goto(groupUrl);
    await expect(ada.page.getByTestId('connection')).toHaveText('Connected');
    await admin.page.goto('/admin/cycles');
    await admin.page.getByRole('button', { name: 'End this read now' }).click();
    await admin.page.getByRole('button', { name: /^Yes, end/ }).click();
    await expect(admin.page.getByText('readers in 2 groups').first()).toBeVisible();
    await expect(ada.page.getByText('This discussion is archived.')).toBeVisible();
    await expect(ada.page.getByLabel('Message', { exact: true })).toHaveCount(0);
    await expect(ada.page.getByRole('log')).toContainText('Hello Ben');

    await ada.page.goto('/dashboard');
    await expect(ada.page.locator('#current')).not.toHaveText(title);
    await expect(ada.page.getByRole('heading', { level: 3, name: title })).toBeVisible();
    const rated = ada.page.waitForResponse((r) => r.url().endsWith('/rating'));
    await ada.page.getByRole('radio', { name: '5 stars' }).check();
    expect((await rated).status()).toBe(200);
    await ada.page.reload();
    await expect(ada.page.getByRole('radio', { name: '5 stars' })).toBeChecked();
  });

  expect(errors).toEqual([]);
});
