/**
 * Core domain types shared across core, server, API, and UI layers.
 */

export type SessionStatus = 'in_progress' | 'submitted' | 'expired';

export type EventType =
  | 'integrity_blur'
  | 'integrity_focus'
  | 'clipboard_paste'
  | 'snapshot';

export interface SessionRecord {
  id: string;
  token: string;
  name: string;
  email: string;
  consent: boolean;
  consentAt: number;
  status: SessionStatus;
  startedAt: number;
  deadlineAt: number;
  submittedAt: number | null;
  code: string | null;
  late: boolean;
  score: number | null;
  createdAt: number;
}

export interface EventRecord {
  id: string;
  sessionId: string;
  type: EventType | string;
  clientTs: number;
  serverTs: number;
  payload: string;
}

export interface IntegrityFocusPayload {
  ts?: number;
  source?: string;
  reason?: string;
}

export interface ClipboardPastePayload {
  length: number;
  ts?: number;
  blocked?: boolean;
}

export interface SnapshotPayload {
  ts?: number;
  mode: 'webcam' | 'canvas';
  thumbnailDataUrl?: string;
  hash?: string;
  width?: number;
  height?: number;
}

export type EventPayload =
  | IntegrityFocusPayload
  | ClipboardPastePayload
  | SnapshotPayload;

export interface NormalizedClientEvent {
  type: EventType;
  clientTs: number;
  payload: EventPayload;
}

export type SafeParsedEvent =
  | {
      ok: true;
      id: string;
      type: EventType;
      clientTs: number;
      serverTs: number;
      payload: EventPayload;
    }
  | {
      ok: false;
      id: string;
      rawType: string;
      clientTs: number | null;
      serverTs: number;
      error: string;
    };

export interface FlagSummary {
  tabSwitches: number;
  largePastes: number;
  totalFlags: number;
  flagged: boolean;
  reasons: string[];
}

export interface BlurFocusPair {
  blurTs: number;
  focusTs: number | null;
  durationMs: number | null;
}

export interface BlurFocusPairingResult {
  events: Array<{ type: 'integrity_blur' | 'integrity_focus'; clientTs: number }>;
  pairs: BlurFocusPair[];
  tabSwitchCount: number;
}
