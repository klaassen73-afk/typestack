import { defineConfig, devices } from '@playwright/test';

// E2E tests assume the dev stack is running:
//   docker compose up -d
// Then:
//   npx playwright install chromium   (one time, downloads the browser)
//   npm run test:e2e
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: 'list',
  timeout: 30_000,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    trace: 'retain-on-failure',
    actionTimeout: 10_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
