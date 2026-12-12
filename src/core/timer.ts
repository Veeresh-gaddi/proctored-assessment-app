import { ASSESSMENT_DURATION_MS, SUBMIT_GRACE_MS } from './config';
import type { SessionRecord, SessionStatus } from './types';

/**
 * Computes the server deadline timestamp from a session start timestamp.
 */
export function computeDeadline(
  startedAt: number,
  durationMs: number = ASSESSMENT_DURATION_MS,
): number {
  if (!Number.isFinite(startedAt) || startedAt < 0) {
    throw new Error('startedAt must be a non-negative finite timestamp');
  }
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    throw new Error('durationMs must be a positive finite duration');
  }
  return startedAt + durationMs;
}

/**
 * Returns remaining milliseconds until deadline, clamped to a minimum of 0.
 */
export function remainingMs(deadline: number, now: number): number {
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) {
    return 0;
  }
  return Math.max(0, deadline - now);
}

/**
 * Determines whether a submission at `now` is strictly beyond `deadline + graceMs`.
 */
export function isLate(
  deadline: number,
  now: number,
  graceMs: number = SUBMIT_GRACE_MS,
): boolean {
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) {
    return true;
  }
  const effectiveGrace = Number.isFinite(graceMs) && graceMs >= 0 ? graceMs : 0;
  return now > deadline + effectiveGrace;
}

/**
 * Lazily resolves the effective session status at time `now` without requiring a cron job.
 */
export function resolveStatus(
  session: Pick<SessionRecord, 'status' | 'deadlineAt'>,
  now: number,
  graceMs: number = SUBMIT_GRACE_MS,
): SessionStatus {
  if (session.status === 'submitted') {
    return 'submitted';
  }
  if (session.status === 'expired') {
    return 'expired';
  }
  if (isLate(session.deadlineAt, now, graceMs)) {
    return 'expired';
  }
  return 'in_progress';
}
