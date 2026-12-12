'use client';

import { useEffect, useRef, useState } from 'react';
import { remainingMs } from '@/core/timer';

interface CountdownTimerProps {
  deadlineAt: number;
  serverOffsetMs: number;
  active: boolean;
  onExpire: () => void;
}

function formatMmSs(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Deadline-anchored countdown timer. Recomputes remaining time from
 * `deadlineAt - (Date.now() + serverOffsetMs)` on every tick and visibility change
 * to prevent background-tab timer drift.
 */
export function CountdownTimer({
  deadlineAt,
  serverOffsetMs,
  active,
  onExpire,
}: CountdownTimerProps) {
  const [msLeft, setMsLeft] = useState<number>(() =>
    remainingMs(deadlineAt, Date.now() + serverOffsetMs),
  );
  const expiredCalledRef = useRef(false);

  useEffect(() => {
    if (!active) return;
    expiredCalledRef.current = false;
    let cancelled = false;
    let intervalId: number | null = null;

    const update = () => {
      if (cancelled) return;
      const next = remainingMs(deadlineAt, Date.now() + serverOffsetMs);
      setMsLeft(next);
      if (next <= 0 && !expiredCalledRef.current) {
        expiredCalledRef.current = true;
        if (intervalId !== null) {
          window.clearInterval(intervalId);
          intervalId = null;
        }
        onExpire();
      }
    };

    update();
    if (!expiredCalledRef.current) {
      intervalId = window.setInterval(update, 250);
    }
    const onVisibility = () => update();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [deadlineAt, serverOffsetMs, active, onExpire]);

  const isUrgent = active && msLeft < 60_000;

  return (
    <div
      className={`timer-box ${isUrgent ? 'timer-urgent' : ''}`}
      data-testid="countdown-timer"
      aria-live="polite"
      aria-label={`Time remaining ${formatMmSs(msLeft)}`}
    >
      {formatMmSs(msLeft)}
    </div>
  );
}
