import type { NormalizedClientEvent } from '@/core/types';

export interface StoredSessionCredentials {
  sessionId: string;
  token: string;
  startedAt: number;
  deadlineAt: number;
  serverOffsetMs: number;
}

const SESSION_KEY = 'assessment_active_session_v1';

export function saveSessionCredentials(creds: StoredSessionCredentials): void {
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(creds));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function loadSessionCredentials(): StoredSessionCredentials | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionCredentials>;
    if (
      typeof parsed.sessionId === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.startedAt === 'number' &&
      typeof parsed.deadlineAt === 'number'
    ) {
      return {
        sessionId: parsed.sessionId,
        token: parsed.token,
        startedAt: parsed.startedAt,
        deadlineAt: parsed.deadlineAt,
        serverOffsetMs: typeof parsed.serverOffsetMs === 'number' ? parsed.serverOffsetMs : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSessionCredentials(): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

export function saveDraftCode(sessionId: string, code: string): void {
  try {
    window.localStorage.setItem(`assessment_draft_${sessionId}`, code);
  } catch {
    // Ignore
  }
}

export function loadDraftCode(sessionId: string): string | null {
  try {
    return window.localStorage.getItem(`assessment_draft_${sessionId}`);
  } catch {
    return null;
  }
}

export function saveQueuedEvents(sessionId: string, events: NormalizedClientEvent[]): void {
  try {
    window.localStorage.setItem(`assessment_queue_${sessionId}`, JSON.stringify(events));
  } catch {
    // Ignore
  }
}

export function loadQueuedEvents(sessionId: string): NormalizedClientEvent[] {
  try {
    const raw = window.localStorage.getItem(`assessment_queue_${sessionId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NormalizedClientEvent[]) : [];
  } catch {
    return [];
  }
}

export function savePendingSubmit(sessionId: string, code: string): void {
  try {
    window.localStorage.setItem(
      `assessment_pending_submit_${sessionId}`,
      JSON.stringify({ code, savedAt: Date.now() }),
    );
  } catch {
    // Ignore
  }
}

export function loadPendingSubmit(sessionId: string): string | null {
  try {
    const raw = window.localStorage.getItem(`assessment_pending_submit_${sessionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code?: unknown };
    return typeof parsed.code === 'string' ? parsed.code : null;
  } catch {
    return null;
  }
}

export function clearPendingSubmit(sessionId: string): void {
  try {
    window.localStorage.removeItem(`assessment_pending_submit_${sessionId}`);
  } catch {
    // Ignore
  }
}
