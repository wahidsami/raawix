import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  retries: 0,
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
  },
});
