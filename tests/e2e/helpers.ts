import { expect, type Browser, type Page } from '@playwright/test';

/** Collects console errors and page crashes, including Content Security Policy violations. */
export function watchErrors(page: Page, errors: string[]) {
  page.on('console', (message) => {
    // A refused API call is logged by the browser; the tests assert those statuses themselves.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
}

export async function newPerson(browser: Browser, errors: string[]) {
  const context = await browser.newContext();
  const page = await context.newPage();
  watchErrors(page, errors);
  return { context, page };
}

export async function signUp(page: Page, name: string, email: string, password: string, genre: string) {
  await page.goto('/signup');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(genre).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Moderate').check();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

export async function logIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}
