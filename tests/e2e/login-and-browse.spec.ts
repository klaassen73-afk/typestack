import { test, expect } from '@playwright/test';

// Assumes the dev stack is running and the seed has been applied so admin
// credentials exist.
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@typestack.local';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'password123';

test('login, browse fonts, create a collection, log out', async ({ page }) => {
  // Login
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // Lands on the font browser
  await expect(page).toHaveURL(/\/fonts$/);
  await expect(page.getByRole('heading', { name: /Fonts|TypeStack/i }).or(page.getByText('font'))).toBeVisible();

  // At least one font card visible
  await expect(page.locator('text=Roboto').first()).toBeVisible({ timeout: 10_000 });

  // Navigate to Collections
  await page.getByRole('link', { name: 'Collections' }).click();
  await expect(page).toHaveURL(/\/collections$/);

  // Create a new collection
  const name = `E2E Test ${Date.now()}`;
  await page.getByRole('button', { name: 'New collection' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();

  // Verify it appears
  await expect(page.locator(`text=${name}`)).toBeVisible();

  // Sign out
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});
