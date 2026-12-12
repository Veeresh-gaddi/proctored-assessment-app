import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3005',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        launchOptions: {
          args: ['--use-fake-device-for-media-stream'],
        },
      },
    },
  ],
  webServer: {
    command: 'npx next dev --port 3005 --hostname 127.0.0.1',
    url: 'http://127.0.0.1:3005',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      REVIEWER_KEY: process.env.REVIEWER_KEY ?? 'dev-reviewer-key-change-me',
      DATABASE_PATH: process.env.DATABASE_PATH ?? ':memory:',
      NEXT_PUBLIC_SNAPSHOT_INTERVAL_MS: process.env.NEXT_PUBLIC_SNAPSHOT_INTERVAL_MS ?? '600',
    },
  },
});
