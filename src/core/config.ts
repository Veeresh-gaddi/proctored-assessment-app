/**
 * Central configuration constants and thresholds for the proctored assessment.
 * All values are pure constants with zero runtime I/O.
 */

export const ASSESSMENT_DURATION_MS = 15 * 60 * 1000;
export const SUBMIT_GRACE_MS = 10_000;
export const MAX_EVENT_BATCH = 50;
export const MAX_CODE_LENGTH = 50_000;
export const MAX_EVENT_PAYLOAD_BYTES = 16_384;

export const MAX_TAB_SWITCHES = 3;
export const LARGE_PASTE_THRESHOLD = 100;

export const SNAPSHOT_INTERVAL_MS = 30_000;
export const EVENT_FLUSH_INTERVAL_MS = 5_000;
export const AUTOSAVE_INTERVAL_MS = 2_000;

/**
 * Resolves the snapshot interval from an optional test-only override string,
 * defaulting to SNAPSHOT_INTERVAL_MS (30,000 ms).
 */
export function resolveSnapshotIntervalMs(overrideRaw?: string): number {
  if (!overrideRaw) {
    return SNAPSHOT_INTERVAL_MS;
  }
  const parsed = Number(overrideRaw);
  if (!Number.isFinite(parsed) || parsed < 200) {
    return SNAPSHOT_INTERVAL_MS;
  }
  return Math.trunc(parsed);
}

export const MAX_NAME_LENGTH = 120;
export const MAX_EMAIL_LENGTH = 254;

export const EVENT_RATE_LIMIT_MAX_REQUESTS = 30;
export const EVENT_RATE_LIMIT_WINDOW_MS = 60_000;

export const ASSESSMENT_QUESTION = {
  id: 'first-non-repeating-char',
  title: 'First Non-Repeating Character',
  language: 'JavaScript / TypeScript',
  prompt:
    'Write a function that returns the first non-repeating character in a string, or null if none exists. Explain time complexity in a comment.',
  starterCode: `/**
 * Returns the first non-repeating character in a string, or null if none exists.
 * Time complexity: O(n) ...
 */
function firstNonRepeatingChar(str) {
  // Your implementation here
}
`,
} as const;
