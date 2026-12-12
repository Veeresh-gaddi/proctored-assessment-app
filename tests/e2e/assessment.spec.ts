import { expect, test, type Page } from '@playwright/test';

const REVIEWER_KEY = process.env.REVIEWER_KEY ?? 'dev-reviewer-key-change-me';

async function startCandidateSession(page: Page, name: string, email: string) {
  await page.goto('/');
  const startButton = page.getByRole('button', { name: /Start Assessment/i });
  await expect(startButton).toBeDisabled();

  await page.getByLabel(/Full Name/i).fill(name);
  await page.getByLabel(/Email Address/i).fill(email);
  await page
    .getByLabel(/I consent to webcam and screen monitoring during this assessment/i)
    .check();

  await expect(startButton).toBeEnabled();
  await startButton.click();
  await expect(page).toHaveURL(/\/assessment$/);
}

test('candidate completes assessment with telemetry and reviewer inspects submission', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  // 1. Onboarding (UC-01) & Workspace load
  const candidateEmail = `e2e-${Date.now()}@example.com`;
  await startCandidateSession(page, 'E2E Candidate', candidateEmail);
  await expect(page.getByTestId('monitoring-indicator')).toBeVisible();
  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: not enabled (using placeholder snapshots)',
  );
  const timerText = await page.getByTestId('countdown-timer').textContent();
  expect(timerText).toMatch(/^(15:00|14:5\d)$/);

  // 2. Trigger blur/focus telemetry including duplicate blur signal to verify dedupe (UC-02)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('blur'));
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForTimeout(150);

  // 3. Paste solution text (>100 chars) into the editor (UC-03)
  const solutionCode = [
    '// Time complexity: O(n) where n is string length',
    'function firstNonRepeatingChar(str) {',
    '  const counts = new Map();',
    '  for (const ch of str) counts.set(ch, (counts.get(ch) || 0) + 1);',
    '  for (const ch of str) if (counts.get(ch) === 1) return ch;',
    '  return null;',
    '}',
  ].join('\n');

  const editor = page.getByTestId('code-editor');
  await editor.click();
  await editor.evaluate((el, text) => {
    const textarea = el as HTMLTextAreaElement;
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    const pasteEvent = new ClipboardEvent('paste', {
      clipboardData: dt,
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(pasteEvent);
  }, solutionCode);

  await editor.fill(solutionCode);

  // 4. Submit assessment and verify countdown stops and switches to Completed badge
  await page.getByTestId('submit-button').click();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();
  await expect(page.getByTestId('countdown-timer')).not.toBeVisible();
  await expect(page.getByTestId('completed-badge')).toHaveText('Completed');

  // Reload submitted session and verify no running timer is shown
  await page.reload();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();
  await expect(page.getByTestId('countdown-timer')).not.toBeVisible();
  await expect(page.getByTestId('completed-badge')).toHaveText('Completed');

  // 5. Open reviewer dashboard and inspect session detail
  await page.goto('/reviewer');
  await page.getByLabel(/Reviewer Key/i).fill(REVIEWER_KEY);
  await page.getByRole('button', { name: /Unlock Reviewer Dashboard/i }).click();

  const table = page.getByTestId('reviewer-sessions-table');
  await expect(table).toBeVisible();
  await table.getByRole('link', { name: 'E2E Candidate' }).first().click();

  await expect(page).toHaveURL(/\/reviewer\/sessions\/.+$/, { timeout: 15_000 });
  await expect(page.getByTestId('submitted-code')).toContainText('firstNonRepeatingChar');
  await expect(page.getByTestId('flags-panel')).toContainText('Large paste detected');
  await expect(page.getByTestId('integrity-timeline')).toBeVisible();
  await expect(page.getByTestId('timeline-event-integrity_blur')).toHaveCount(1);
  await expect(page.getByTestId('timeline-event-integrity_focus')).toHaveCount(1);
  await expect(page.getByTestId('timeline-event-clipboard_paste')).toHaveCount(1);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('camera permission denied falls back to canvas placeholder snapshots cleanly', async ({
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

  const cdp = await context.newCDPSession(page);
  await cdp.send('Browser.setPermission', {
    origin: baseURL ?? 'http://127.0.0.1:3005',
    permission: { name: 'camera' },
    setting: 'denied',
  });

  const email = `denied-cam-${Date.now()}@example.com`;
  await startCandidateSession(page, 'Blocked Camera Candidate', email);

  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: not enabled (using placeholder snapshots)',
  );
  await page.getByTestId('enable-camera-button').click();

  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: permission blocked (NotAllowedError) — using placeholder snapshots',
  );
  await expect.poll(() => warnings.some((w) => w.includes('NotAllowedError'))).toBe(true);
  await expect(page.getByTestId('monitoring-indicator')).toContainText('placeholder');

  // Wait for placeholder snapshot (600ms test override)
  await page.waitForTimeout(1000);

  await page.getByTestId('code-editor').fill('function firstNonRepeatingChar() { return null; }');
  await page.getByTestId('submit-button').click();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();

  await page.goto('/reviewer');
  await page.getByLabel(/Reviewer Key/i).fill(REVIEWER_KEY);
  await page.getByRole('button', { name: /Unlock Reviewer Dashboard/i }).click();
  await page
    .getByTestId('reviewer-sessions-table')
    .getByRole('link', { name: 'Blocked Camera Candidate' })
    .first()
    .click();

  await expect(page).toHaveURL(/\/reviewer\/sessions\/.+$/, { timeout: 15_000 });
  const snapshotItems = page.getByTestId('timeline-event-snapshot');
  await expect(snapshotItems.first()).toBeVisible();
  await expect(snapshotItems.first()).toContainText('Mode: canvas');
  expect(pageErrors).toEqual([]);
});

test('no camera available (NotFoundError) falls back to canvas placeholder snapshots cleanly', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          Promise.reject(new DOMException('Requested device not found', 'NotFoundError')),
      },
    });
  });

  const email = `nocam-${Date.now()}@example.com`;
  await startCandidateSession(page, 'No Camera Candidate', email);

  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: not enabled (using placeholder snapshots)',
  );
  await page.getByTestId('enable-camera-button').click();

  await expect(page.getByTestId('camera-status')).toHaveText(
    'Camera: no camera found (NotFoundError) — using placeholder snapshots',
  );
  await expect(page.getByTestId('monitoring-indicator')).toContainText('placeholder');

  await page.waitForTimeout(1000);
  await page.getByTestId('code-editor').fill('function firstNonRepeatingChar() { return null; }');
  await page.getByTestId('submit-button').click();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();

  await page.goto('/reviewer');
  await page.getByLabel(/Reviewer Key/i).fill(REVIEWER_KEY);
  await page.getByRole('button', { name: /Unlock Reviewer Dashboard/i }).click();
  await page
    .getByTestId('reviewer-sessions-table')
    .getByRole('link', { name: 'No Camera Candidate' })
    .first()
    .click();

  await expect(page).toHaveURL(/\/reviewer\/sessions\/.+$/, { timeout: 15_000 });
  const snapshotItems = page.getByTestId('timeline-event-snapshot');
  await expect(snapshotItems.first()).toBeVisible();
  await expect(snapshotItems.first()).toContainText('Mode: canvas');
  expect(pageErrors).toEqual([]);
});
