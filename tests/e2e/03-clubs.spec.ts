import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { audit, check, SHOTS } from './audit';
import { E2E } from './config';
import { logIn, newPerson } from './helpers';
import { epub } from '../fixtures';

test('a private club, from application to the end of a read', async ({ browser }) => {
  test.setTimeout(420_000);
  mkdirSync(SHOTS, { recursive: true });
  const errors: string[] = [];
  const problems: string[] = [];
  const admin = await newPerson(browser, errors);
  const host = await newPerson(browser, errors);
  const friend = await newPerson(browser, errors);
  const join = async (page: typeof host.page, name: string) => {
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Email').fill(`${name.toLowerCase()}@example.test`);
    await page.getByLabel('Password').fill(`${name.toLowerCase()}-password-1`);
    await page.getByRole('button', { name: 'Create account' }).click();
  };

  await test.step('a new person skips the general club and applies', async () => {
    await host.page.goto('/signup');
    await join(host.page, 'Hana');
    await expect(host.page).toHaveURL(/\/onboarding$/);
    await host.page.getByRole('button', { name: 'Skip the general club' }).click();
    await expect(host.page).toHaveURL(/\/dashboard$/);
    await audit(host.page, 'clubs-none', '/clubs', problems);
    await audit(host.page, 'club-new', '/clubs/new', problems);
    await host.page.getByLabel('Club name').fill('The Lantern Circle');
    await host.page.getByLabel('What is it about?').fill('Old mysteries, read slowly and talked over.');
    await host.page.getByLabel('I accept the Host rules').check();
    await host.page.getByRole('button', { name: 'Start the club' }).click();
    await expect(host.page.getByText('waiting for the site owner')).toBeVisible();
  });
  const clubUrl = host.page.url();

  await test.step('the owner approves it', async () => {
    await logIn(admin.page, E2E.admin.email, E2E.admin.newPassword);
    await expect(admin.page).toHaveURL(/\/dashboard$/);
    await audit(admin.page, 'admin-clubs-pending', '/admin/clubs', problems);
    await admin.page.getByRole('button', { name: 'Approve' }).click();
    await expect(admin.page.getByText('No applications are waiting.')).toBeVisible();
  });

  let invite = '';
  await test.step('the Host uploads a book, starts a read and shares the link', async () => {
    await host.page.reload();
    await host.page.getByText('Upload a book').click();
    const form = host.page.locator('form').filter({ has: host.page.getByRole('button', { name: 'Add book' }) });
    await form.getByLabel('Title').fill('The Lamp in the Window');
    await form.getByLabel('Author').fill('Hana Host');
    await form.getByLabel('Description').fill('A short mystery.');
    await host.page.getByLabel(/Book file/).setInputFiles({
      name: 'lamp.epub',
      mimeType: 'application/epub+zip',
      buffer: await epub(['<h1>The Lamp</h1><p>A light was burning where no light should be.</p>']),
    });
    await host.page.getByLabel(/I confirm/).check();
    await host.page.getByRole('button', { name: 'Add book' }).click();
    await expect(host.page.getByText('Book added to your club.')).toBeVisible();
    await host.page.getByLabel('Book for everyone').selectOption({ label: 'The Lamp in the Window, Hana Host (your upload)' });
    const ends = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    await host.page.getByLabel('Ends').fill(ends);
    await host.page.getByRole('button', { name: 'Start the read' }).click();
    await expect(host.page.getByRole('link', { name: 'Read', exact: true })).toBeVisible();
    invite = await host.page.getByLabel('Invite link').inputValue();
    await expect(host.page.getByRole('link', { name: 'Share on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/);
    await audit(host.page, 'club-host', clubUrl, problems);
  });

  await test.step('a logged-out visitor sees only the invitation, signs up and joins', async () => {
    await friend.page.goto(invite);
    await expect(friend.page.getByRole('heading', { name: 'The Lantern Circle' })).toBeVisible();
    await expect(friend.page.getByText('Old mysteries, read slowly')).toBeVisible();
    await expect(friend.page.getByText('The Lamp in the Window')).toHaveCount(0);
    await expect(friend.page.getByText('Hana')).toHaveCount(0);
    await audit(friend.page, 'invite', invite, problems);
    await friend.page.getByRole('link', { name: 'Sign up to join' }).click();
    await join(friend.page, 'Femi');
    await friend.page.getByRole('button', { name: 'Join this club' }).click();
    await expect(friend.page).toHaveURL(clubUrl);
    await audit(friend.page, 'club-member', clubUrl, problems);
  });

  let chat = '';
  await test.step('they read and talk', async () => {
    await friend.page.getByRole('link', { name: 'Read', exact: true }).click();
    await expect(friend.page.getByTestId('chapter')).toContainText('A light was burning');
    await friend.page.goto(clubUrl);
    chat = (await friend.page.getByRole('link', { name: /Join discussion/ }).getAttribute('href'))!;
    await friend.page.goto(chat);
    await host.page.goto(chat);
    for (const person of [friend, host]) await expect(person.page.getByTestId('connection')).toHaveText('Connected');
    await friend.page.getByLabel('Message', { exact: true }).fill('Who lit it, do you think?');
    await friend.page.getByRole('button', { name: 'Send' }).click();
    await expect(host.page.getByRole('log')).toContainText('Who lit it', { timeout: 10_000 });
    await host.page.getByLabel('Message', { exact: true }).fill('I have a guess.');
    await host.page.getByRole('button', { name: 'Send' }).click();
    await expect(friend.page.getByRole('log')).toContainText('I have a guess.', { timeout: 10_000 });
    expect((await admin.page.goto(chat))!.status()).toBe(404);
    expect((await admin.page.goto(clubUrl))!.status()).toBe(404);
    errors.length = 0; // those two refusals
  });

  await test.step('a report reaches the owner, who sees only what was reported', async () => {
    await friend.page.getByRole('button', { name: 'Actions for message from Hana' }).click();
    await friend.page.getByRole('button', { name: 'Report' }).click();
    await friend.page.getByLabel('What is wrong with it?').fill('Spoils the ending');
    await friend.page.getByRole('button', { name: 'Send report' }).click();
    await expect(friend.page.getByText('Report sent to the admin.')).toBeVisible();
    await friend.page.goto(clubUrl);
    await friend.page.getByText('Report this book').click();
    await friend.page.getByLabel('What is wrong with it?').fill('I think it is copied');
    await friend.page.getByRole('button', { name: 'Send report' }).click();
    await expect(friend.page.getByText('The site owner will review')).toBeVisible();
    await audit(admin.page, 'admin-reports-club', '/admin/reports', problems);
    const main = admin.page.getByRole('main');
    await expect(main).toContainText('I have a guess.');
    await expect(main).toContainText('I think it is copied');
    await expect(main).not.toContainText('Who lit it');
    await audit(admin.page, 'admin-clubs', '/admin/clubs', problems);
    await admin.page.getByText('Manage').click();
    await check(admin.page, 'admin-clubs-manage', problems);
    await audit(admin.page, 'admin-overview-clubs', '/admin', problems);
  });

  await test.step('the Host ends the read', async () => {
    await host.page.goto(clubUrl);
    await host.page.getByRole('button', { name: 'End this read' }).click();
    await host.page.getByRole('button', { name: /^Yes, end/ }).click();
    await expect(host.page.getByRole('heading', { level: 3, name: 'The Lamp in the Window' })).toBeVisible();
    await expect(host.page.getByRole('radio', { name: '5 stars' })).toHaveCount(1);
    await friend.page.goto(chat);
    await expect(friend.page.getByText('This discussion is archived.')).toBeVisible();
    await audit(friend.page, 'club-history', clubUrl, problems);
    await audit(friend.page, 'dashboard-club-only', '/dashboard', problems);
  });

  await test.step('the club pages in evening colours, and the invitation preview', async () => {
    for (const person of [host, friend]) await person.page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await audit(host.page, 'dark-club-host', clubUrl, problems);
    await audit(friend.page, 'dark-club-history', clubUrl, problems);
    await audit(friend.page, 'dark-clubs', '/clubs', problems);
    await audit(friend.page, 'dark-invite', invite, problems);
    await audit(friend.page, 'dark-dashboard-club', '/dashboard', problems);
    await friend.page.goto(invite);
    const picture = (await friend.page.locator('meta[property="og:image"]').getAttribute('content'))!;
    const response = await friend.page.request.get(new URL(picture).pathname + new URL(picture).search);
    expect(response.headers()['content-type']).toBe('image/png');
    writeFileSync(`${SHOTS}/invite-preview.png`, await response.body());
  });

  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});
