import { defineConfig, devices } from '@playwright/test';
import { E2E } from './tests/e2e/config';

export default defineConfig({
  testDir: 'tests/e2e',
  globalTeardown: './tests/e2e/global-teardown.ts',
  // The specs share one database and run in file order: journey first, then the page checks.
  workers: 1,
  fullyParallel: false,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: { baseURL: E2E.url, trace: 'retain-on-failure', screenshot: 'only-on-failure', actionTimeout: 20_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Needs `npm run build` first.
  webServer: {
    command: 'npx tsx scripts/test-server.ts',
    url: `${E2E.url}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
