import { expect, test } from '@playwright/test';

const REVIEWER_KEY = process.env.REVIEWER_KEY ?? 'dev-reviewer-key-change-me';

test('camera denied then allowed recovers on Enable camera retry without reload', async ({
  page,
  context,
  baseURL,
}) => {
  const warnings: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'warning') warnings.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const origin = baseURL ?? 'http://127.0.0.1:3005';
  const cdp = await context.newCDPSession(page);
  await cdp.send('Browser.setPermission', {
    origin,
    permission: { name: 'camera' },
    setting: 'denied',
  });

  await page.goto('/');
  await page.getByLabel(/Full Name/i).fill('Recovery Candidate');
  await page.getByLabel(/Email Address/i).fill(`recover-${Date.now()}@example.com`);
  await page
    .getByLabel(/I consent to webcam and screen monitoring during this assessment/i)
    .check();
  await page.getByRole('button', { name: /Start Assessment/i }).click();
  await expect(page).toHaveURL(/\/assessment$/);

  // First click while denied -> shows real permission blocked reason and logs warning
  await page.getByTestId('enable-camera-button').click();
  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: permission blocked (NotAllowedError) — using placeholder snapshots',
  );
  expect(warnings.some((w) => w.includes('NotAllowedError'))).toBe(true);

  // Now allow permission in browser settings without reloading the page
  await context.grantPermissions(['camera'], { origin });
  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: not enabled (using placeholder snapshots)',
  );

  // Click Enable camera again -> recovers to active and captures Mode: webcam
  await page.getByTestId('enable-camera-button').click();
  await expect(page.getByTestId('camera-status')).toHaveText('Camera: active');
  await page.waitForTimeout(1200);

  await page.getByTestId('code-editor').fill('function firstNonRepeatingChar() { return null; }');
  await page.getByTestId('submit-button').click();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();

  await page.goto('/reviewer');
  await page.getByLabel(/Reviewer Key/i).fill(REVIEWER_KEY);
  await page.getByRole('button', { name: /Unlock Reviewer Dashboard/i }).click();
  await page
    .getByTestId('reviewer-sessions-table')
    .getByRole('link', { name: 'Recovery Candidate' })
    .first()
    .click();

  await expect(page).toHaveURL(/\/reviewer\/sessions\/.+$/, { timeout: 15_000 });
  await expect(
    page.getByTestId('timeline-event-snapshot').filter({ hasText: 'Mode: webcam' }).first(),
  ).toBeVisible();
  expect(pageErrors).toEqual([]);
});
