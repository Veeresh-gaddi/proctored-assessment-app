import { expect, test } from '@playwright/test';

const REVIEWER_KEY = process.env.REVIEWER_KEY ?? 'dev-reviewer-key-change-me';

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

  // 1. Onboarding (UC-01)
  await page.goto('/');
  const startButton = page.getByRole('button', { name: /Start Assessment/i });
  await expect(startButton).toBeDisabled();

  const candidateEmail = `e2e-${Date.now()}@example.com`;
  await page.getByLabel(/Full Name/i).fill('E2E Candidate');
  await page.getByLabel(/Email Address/i).fill(candidateEmail);
  await page
    .getByLabel(/I consent to webcam and screen monitoring during this assessment/i)
    .check();

  await expect(startButton).toBeEnabled();
  await startButton.click();

  // 2. Assessment workspace loads with ~15:00 countdown and honest Monitoring active pill (no camera bar)
  await expect(page).toHaveURL(/\/assessment$/);
  await expect(page.getByTestId('monitoring-indicator')).toHaveText('Monitoring active');
  await expect(page.getByTestId('enable-camera-button')).toHaveCount(0);
  await expect(page.getByTestId('camera-status')).toHaveCount(0);
  const timerText = await page.getByTestId('countdown-timer').textContent();
  expect(timerText).toMatch(/^(15:00|14:5\d)$/);

  // 3. Trigger blur/focus telemetry including duplicate blur signal to verify dedupe (UC-02)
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

  // 4. Paste solution text (>100 chars) into the editor (UC-03) and allow synthetic snapshot tick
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

  // Wait for at least one synthetic snapshot tick (600ms test override)
  await page.waitForTimeout(800);

  // 5. Submit assessment and verify countdown stops and switches to Completed badge
  await page.getByTestId('submit-button').click();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();
  await expect(page.getByTestId('countdown-timer')).not.toBeVisible();
  await expect(page.getByTestId('completed-badge')).toHaveText('Completed');

  // Reload submitted session and verify no running timer is shown
  await page.reload();
  await expect(page.getByTestId('submission-confirmation')).toBeVisible();
  await expect(page.getByTestId('countdown-timer')).not.toBeVisible();
  await expect(page.getByTestId('completed-badge')).toHaveText('Completed');

  // 6. Open reviewer dashboard and inspect session detail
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
  await expect(page.getByTestId('timeline-event-snapshot').first()).toBeVisible();
  await expect(page.getByTestId('timeline-event-snapshot').first()).toContainText('Mode: canvas');

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
