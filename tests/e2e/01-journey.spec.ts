import { expect, test } from '@playwright/test';
import { E2E } from './config';
import { logIn, newPerson, signUp } from './helpers';
import { check } from './audit';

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

  await test.step('replies, tags and the message menu', async () => {
    const log = (page: typeof ada.page) => page.getByRole('log');
    const original = log(ada.page).getByRole('listitem').filter({ hasText: 'Hello Ben, have you started?' }).first();
    // The menu works from the keyboard and closes with Escape.
    const actions = ben.page.getByRole('button', { name: 'Actions for message from Ada' }).first();
    await actions.press('Enter');
    await expect(ben.page.getByRole('button', { name: 'Reply', exact: true })).toBeFocused();
    await ben.page.keyboard.press('Escape');
    await expect(actions).toBeFocused();
    await expect(ben.page.getByRole('button', { name: 'Reply', exact: true })).toHaveCount(0);

    await actions.click();
    await ben.page.getByRole('button', { name: 'Reply', exact: true }).click();
    await expect(ben.page.getByText('Replying to Ada')).toBeVisible();
    await ben.page.getByRole('button', { name: 'Cancel reply' }).click();
    await expect(ben.page.getByText('Replying to Ada')).toHaveCount(0);

    // Swiping a message to the right replies to it.
    const bubble = log(ben.page).locator('.bubble').filter({ hasText: 'Hello Ben' });
    const at = (x: number) => ({ pointerType: 'touch', pointerId: 7, clientX: x, clientY: 100, bubbles: true });
    await bubble.dispatchEvent('pointerdown', at(20));
    await bubble.dispatchEvent('pointermove', at(110));
    await bubble.dispatchEvent('pointerup', at(110));
    await expect(ben.page.getByText('Replying to Ada')).toBeVisible();

    // Typing @ lists the group, and the keyboard picks from it.
    const box = ben.page.getByLabel('Message', { exact: true });
    await box.pressSequentially('Yes, @A');
    await expect(ben.page.getByRole('option', { name: 'Ada' })).toBeVisible();
    await expect(ben.page.getByRole('option')).toHaveCount(1);
    await ben.page.setViewportSize({ width: 360, height: 800 });
    const problems: string[] = [];
    await check(ben.page, 'chat-reply-and-tag', problems, { fullPage: false });
    await ben.page.setViewportSize({ width: 1280, height: 720 });
    await box.press('Enter');
    await expect(box).toHaveValue('Yes, @Ada ');
    await box.pressSequentially('I have');
    await box.press('Enter');

    const reply = log(ada.page).getByRole('listitem').filter({ hasText: 'I have' });
    await expect(reply.locator('mark')).toHaveText('@Ada');
    const quote = reply.getByRole('button', { name: /Replying to: Hello Ben/ });
    await expect(quote).toContainText('Ada');
    await quote.click();
    await expect(original).toHaveClass(/bubble-found/);
    await expect(original).toBeFocused();

    await ada.page.goto('/profile');
    await ben.page.getByLabel('Message', { exact: true }).pressSequentially('@Ada');
    await ben.page.getByRole('option', { name: 'Ada' }).click();
    const tagged = ben.page.waitForResponse((r) => r.url().endsWith('/messages') && r.request().method() === 'POST');
    await box.press('Enter');
    expect((await tagged).ok()).toBe(true);
    await ada.page.goto('/dashboard');
    await expect(ada.page.getByText('mentioned you')).toBeVisible();
    await check(ada.page, 'dashboard-mentioned', problems);
    await ada.page.setViewportSize({ width: 1280, height: 720 });
    await ada.page.goto(groupUrl);
    await expect(ada.page.getByTestId('connection')).toHaveText('Connected');
    await ada.page.getByRole('button', { name: 'Actions for message from Ben' }).last().click();
    await check(ada.page, 'chat-menu', problems, { fullPage: false });
    await ada.page.keyboard.press('Escape');
    await ada.page.setViewportSize({ width: 1280, height: 720 });
    await ada.page.goto('/dashboard');
    await expect(ada.page.getByText('mentioned you')).toHaveCount(0);
    await ada.page.goto(groupUrl);
    await expect(ada.page.getByTestId('connection')).toHaveText('Connected');
    expect(problems).toEqual([]);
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

  await test.step('quoting a sentence, and landing on it again', async () => {
    const problems: string[] = [];
    await ada.page.goto('/dashboard');
    const reader = (await ada.page.getByRole('link', { name: 'Read', exact: true }).getAttribute('href'))!;
    await ada.page.goto(reader);
    const chapter = ada.page.getByTestId('chapter');
    const counter = ada.page.getByText(/^\d+ of \d+$/);
    await expect(chapter).toBeVisible();
    for (let number = 2; number < 12; number++) {
      await ada.page.getByRole('button', { name: 'Next' }).click();
      await expect(counter).toHaveText(new RegExp(`^${number} of`));
      await expect(chapter).toBeVisible();
      if ((await chapter.locator('p').first().innerText()).length > 80) break;
    }

    // Without selecting anything: a list of sentences, usable from the keyboard.
    await ada.page.getByRole('button', { name: 'Quote', exact: true }).press('Enter');
    const list = ada.page.getByRole('dialog', { name: 'Choose a sentence to discuss' });
    await expect(list.getByRole('listitem').first()).toBeVisible();
    await check(ada.page, 'reader-sentences', problems, { fullPage: false });
    await ada.page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);

    // Selecting a sentence offers to discuss it.
    const sentence = await chapter.locator('p').first().evaluate((p) => {
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode() as Text;
      while (node.data.trim().length < 20) node = walker.nextNode() as Text;
      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, Math.min(node.data.length, 60));
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      return range.toString().replace(/\s+/g, ' ').trim();
    });
    await ada.page.getByRole('button', { name: 'Discuss', exact: true }).click();
    const dock = ada.page.getByRole('complementary', { name: 'Group discussion' });
    await expect(dock.getByRole('button', { name: 'Cancel quote' })).toBeVisible();
    await ada.page.setViewportSize({ width: 360, height: 800 });
    await check(ada.page, 'reader-quote-attached', problems, { fullPage: false });
    await ada.page.setViewportSize({ width: 1280, height: 720 });
    await dock.getByLabel('Message', { exact: true }).fill('What do you make of this line?');
    await dock.getByRole('button', { name: 'Send' }).click();
    await expect(dock.locator('figure.passage-quote')).toContainText(sentence);

    // The passage is underlined; choosing it shows the message.
    const mark = chapter.locator('.passage-mark').first();
    await expect(mark).toBeVisible();
    await dock.getByRole('button', { name: 'Close' }).click();
    await mark.press('Enter');
    const about = ada.page.getByRole('dialog', { name: 'About this passage' });
    await expect(about).toContainText('What do you make of this line?');
    await check(ada.page, 'reader-passage-messages', problems, { fullPage: false });
    await about.getByRole('button', { name: 'Close' }).click();
    await ada.page.getByRole('button', { name: /^Marks/ }).click();
    await expect(chapter.locator('.passage-mark')).toHaveCount(0);
    await ada.page.getByRole('button', { name: /^Marks/ }).click();
    await expect(chapter.locator('.passage-mark').first()).toBeVisible();

    // Ben has not read that far, so the quote waits for a tap and the jump asks first.
    await ben.page.goto(groupUrl);
    const log = ben.page.getByRole('log');
    await expect(log).not.toContainText(sentence);
    await log.getByRole('button', { name: 'From further ahead: tap to show' }).click();
    await expect(log.locator('figure.passage-quote')).toContainText(sentence);
    await check(ben.page, 'chat-quote', problems, { fullPage: false });
    await log.getByRole('button', { name: 'Go to passage' }).click();
    await log.getByRole('button', { name: 'Go there' }).click();
    await expect(ben.page).toHaveURL(/\/read\/.+passage=/);
    await expect.poll(() => ben.page.locator('.passage-found').allInnerTexts().then((t) => t.join('').replace(/\s+/g, ' ').trim())).toBe(sentence);
    await expect(ben.page.locator('.passage-found').first()).toBeInViewport();
    await check(ben.page, 'reader-visiting', problems, { fullPage: false });
    await ben.page.getByRole('button', { name: 'Back to where I was' }).click();
    await expect(ben.page.getByText(/^1 of \d+$/)).toBeVisible();
    await ben.page.goto(groupUrl);
    await expect(ben.page.getByRole('button', { name: 'From further ahead: tap to show' })).toBeVisible();
    await expect(ben.page.getByTestId('connection')).toHaveText('Connected');
    expect(problems).toEqual([]);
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
