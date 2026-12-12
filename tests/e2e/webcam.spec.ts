import { expect, test } from '@playwright/test';

const REVIEWER_KEY = process.env.REVIEWER_KEY ?? 'dev-reviewer-key-change-me';

test.use({
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
  permissions: ['camera'],
});

test('enabling camera captures webcam snapshot and displays Mode: webcam in reviewer timeline', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/');
  const startButton = page.getByRole('button', { name: /Start Assessment/i });
  await expect(startButton).toBeDisabled();

  const email = `webcam-${Date.now()}@example.com`;
  await page.getByLabel(/Full Name/i).fill('Webcam Candidate');
  await page.getByLabel(/Email Address/i).fill(email);
  await page
    .getByLabel(/I consent to webcam and screen monitoring during this assessment/i)
    .check();
  await startButton.click();
  await expect(page).toHaveURL(/\/assessment$/);

  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: not enabled (using placeholder snapshots)',
  );
  await page.getByTestId('enable-camera-button').click();

  await expect(page.getByTestId('camera-status')).toHaveText('Camera: active', {
    timeout: 10_000,
  });
  await expect(page.getByTestId('monitoring-indicator')).toContainText('camera active');

  // Wait for at least one snapshot interval (600ms test override)
  await page.waitForTimeout(1000);

  await page.getByTestId('code-editor').fill('function firstNonRepeatingChar() { return null; }');
  await page.getByTestId('submit-button').click();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();

  await page.goto('/reviewer');
  await page.getByLabel(/Reviewer Key/i).fill(REVIEWER_KEY);
  await page.getByRole('button', { name: /Unlock Reviewer Dashboard/i }).click();
  await page
    .getByTestId('reviewer-sessions-table')
    .getByRole('link', { name: 'Webcam Candidate' })
    .first()
    .click();

  await expect(page).toHaveURL(/\/reviewer\/sessions\/.+$/, { timeout: 15_000 });
  const snapshotItems = page.getByTestId('timeline-event-snapshot');
  await expect(snapshotItems.filter({ hasText: 'Mode: webcam' }).first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});
