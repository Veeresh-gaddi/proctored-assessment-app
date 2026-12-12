import { describe, expect, it } from 'vitest';
import { ASSESSMENT_DURATION_MS, SUBMIT_GRACE_MS } from '@/core/config';
import { computeDeadline, isLate, remainingMs, resolveStatus } from '@/core/timer';

describe('core/timer', () => {
  const start = 1_700_000_000_000;
  const deadline = computeDeadline(start, ASSESSMENT_DURATION_MS);

  it('computes deadline accurately from start and duration', () => {
    expect(deadline).toBe(start + 15 * 60 * 1000);
    expect(() => computeDeadline(-1)).toThrow();
    expect(() => computeDeadline(start, 0)).toThrow();
  });

  it('calculates remainingMs and never returns negative values', () => {
    expect(remainingMs(deadline, start)).toBe(ASSESSMENT_DURATION_MS);
    expect(remainingMs(deadline, deadline - 5000)).toBe(5000);
    expect(remainingMs(deadline, deadline)).toBe(0);
    expect(remainingMs(deadline, deadline + 25_000)).toBe(0);
    expect(remainingMs(Number.NaN, start)).toBe(0);
  });

  it('evaluates isLate around deadline and grace boundaries', () => {
    expect(isLate(deadline, deadline - 1, SUBMIT_GRACE_MS)).toBe(false);
    expect(isLate(deadline, deadline, SUBMIT_GRACE_MS)).toBe(false);
    expect(isLate(deadline, deadline + SUBMIT_GRACE_MS - 1, SUBMIT_GRACE_MS)).toBe(false);
    expect(isLate(deadline, deadline + SUBMIT_GRACE_MS, SUBMIT_GRACE_MS)).toBe(false);
    expect(isLate(deadline, deadline + SUBMIT_GRACE_MS + 1, SUBMIT_GRACE_MS)).toBe(true);
  });

  it('lazily resolves session status based on stored status and server time', () => {
    expect(resolveStatus({ status: 'in_progress', deadlineAt: deadline }, deadline - 1000)).toBe(
      'in_progress',
    );
    expect(
      resolveStatus({ status: 'in_progress', deadlineAt: deadline }, deadline + SUBMIT_GRACE_MS),
    ).toBe('in_progress');
    expect(
      resolveStatus(
        { status: 'in_progress', deadlineAt: deadline },
        deadline + SUBMIT_GRACE_MS + 1,
      ),
    ).toBe('expired');
    expect(
      resolveStatus(
        { status: 'submitted', deadlineAt: deadline },
        deadline + SUBMIT_GRACE_MS + 50_000,
      ),
    ).toBe('submitted');
    expect(resolveStatus({ status: 'expired', deadlineAt: deadline }, start)).toBe('expired');
  });
});
