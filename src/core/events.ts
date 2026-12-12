import { z } from 'zod';
import { MAX_CODE_LENGTH, MAX_EVENT_BATCH, MAX_EVENT_PAYLOAD_BYTES } from './config';
import type {
  BlurFocusPair,
  BlurFocusPairingResult,
  EventPayload,
  EventType,
  NormalizedClientEvent,
  SafeParsedEvent,
} from './types';

export const EventTypeSchema = z.enum([
  'integrity_blur',
  'integrity_focus',
  'clipboard_paste',
  'snapshot',
]);

export const IntegrityFocusPayloadSchema = z
  .object({
    ts: z.number().finite().nonnegative().optional(),
    source: z.string().trim().max(64).optional(),
    reason: z.string().trim().max(120).optional(),
  })
  .strict();

export const ClipboardPastePayloadSchema = z
  .object({
    length: z
      .number()
      .int()
      .nonnegative()
      .max(MAX_CODE_LENGTH * 2),
    ts: z.number().finite().nonnegative().optional(),
    blocked: z.boolean().optional(),
  })
  .strict();

export const SnapshotPayloadSchema = z
  .object({
    ts: z.number().finite().nonnegative().optional(),
    mode: z.enum(['webcam', 'canvas']),
    thumbnailDataUrl: z
      .string()
      .max(12_000)
      .refine((val) => val.startsWith('data:image/'), {
        message: 'thumbnailDataUrl must be an image data URL',
      })
      .optional(),
    hash: z.string().trim().max(128).optional(),
    width: z.number().int().positive().max(1024).optional(),
    height: z.number().int().positive().max(1024).optional(),
  })
  .strict();

export const ClientEventEnvelopeSchema = z.object({
  type: EventTypeSchema,
  clientTs: z.number().finite().nonnegative(),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const EventBatchRequestSchema = z.object({
  events: z.array(z.unknown()).max(MAX_EVENT_BATCH),
});

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function validatePayloadForType(
  type: EventType,
  payload: unknown,
): { ok: true; data: EventPayload } | { ok: false; reason: string } {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, reason: 'Payload must be a JSON object' };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return { ok: false, reason: 'Payload is not JSON-serializable' };
  }

  if (utf8ByteLength(serialized) > MAX_EVENT_PAYLOAD_BYTES) {
    return {
      ok: false,
      reason: `Payload exceeds maximum size of ${MAX_EVENT_PAYLOAD_BYTES} bytes`,
    };
  }

  const parsed =
    type === 'clipboard_paste'
      ? ClipboardPastePayloadSchema.safeParse(payload)
      : type === 'snapshot'
        ? SnapshotPayloadSchema.safeParse(payload)
        : IntegrityFocusPayloadSchema.safeParse(payload);

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      reason: firstIssue
        ? `${firstIssue.path.join('.') || 'payload'}: ${firstIssue.message}`
        : 'Invalid payload',
    };
  }

  return { ok: true, data: parsed.data };
}

/**
 * Validates and normalizes an incoming client telemetry event without throwing.
 */
export function normalizeEvent(
  raw: unknown,
): { ok: true; event: NormalizedClientEvent } | { ok: false; reason: string } {
  const envelope = ClientEventEnvelopeSchema.safeParse(raw);
  if (!envelope.success) {
    const firstIssue = envelope.error.issues[0];
    return {
      ok: false,
      reason: firstIssue
        ? `${firstIssue.path.join('.') || 'event'}: ${firstIssue.message}`
        : 'Malformed event envelope',
    };
  }

  const payloadResult = validatePayloadForType(envelope.data.type, envelope.data.payload);
  if (!payloadResult.ok) {
    return payloadResult;
  }

  return {
    ok: true,
    event: {
      type: envelope.data.type,
      clientTs: Math.trunc(envelope.data.clientTs),
      payload: payloadResult.data,
    },
  };
}

/**
 * Safely parses a stored or raw event (including JSON-string payloads) without ever throwing.
 * Corrupt or malformed records return an `{ ok: false, ... }` descriptor for resilient UI rendering.
 */
export function safeParseEvent(input: {
  id?: unknown;
  type?: unknown;
  clientTs?: unknown;
  serverTs?: unknown;
  payload?: unknown;
}): SafeParsedEvent {
  const id = typeof input.id === 'string' && input.id.length > 0 ? input.id : 'unknown';
  const serverTs =
    typeof input.serverTs === 'number' && Number.isFinite(input.serverTs) ? input.serverTs : 0;
  const rawType = typeof input.type === 'string' ? input.type : 'unknown';

  const typeResult = EventTypeSchema.safeParse(input.type);
  if (!typeResult.success) {
    return {
      ok: false,
      id,
      rawType,
      clientTs:
        typeof input.clientTs === 'number' && Number.isFinite(input.clientTs)
          ? input.clientTs
          : null,
      serverTs,
      error: `Unknown event type: ${rawType}`,
    };
  }

  if (
    typeof input.clientTs !== 'number' ||
    !Number.isFinite(input.clientTs) ||
    input.clientTs < 0
  ) {
    return {
      ok: false,
      id,
      rawType,
      clientTs: null,
      serverTs,
      error: 'Invalid clientTs',
    };
  }

  let parsedPayload: unknown = input.payload;
  if (typeof input.payload === 'string') {
    try {
      parsedPayload = JSON.parse(input.payload);
    } catch {
      return {
        ok: false,
        id,
        rawType,
        clientTs: input.clientTs,
        serverTs,
        error: 'Malformed JSON payload',
      };
    }
  } else if (input.payload === undefined) {
    parsedPayload = {};
  }

  const payloadResult = validatePayloadForType(typeResult.data, parsedPayload);
  if (!payloadResult.ok) {
    return {
      ok: false,
      id,
      rawType,
      clientTs: input.clientTs,
      serverTs,
      error: payloadResult.reason,
    };
  }

  return {
    ok: true,
    id,
    type: typeResult.data,
    clientTs: Math.trunc(input.clientTs),
    serverTs,
    payload: payloadResult.data,
  };
}

/**
 * Deduplicates and pairs blur/focus events so rapid alternating or duplicate
 * visibilitychange + window blur/focus signals collapse into strictly alternating,
 * non-overlapping blur -> focus pairs.
 */
export function pairBlurFocus(
  rawEvents: ReadonlyArray<{ type: string; clientTs: number }>,
): BlurFocusPairingResult {
  const relevant = rawEvents
    .map((event, index) => ({ event, index }))
    .filter(
      (
        item,
      ): item is {
        event: { type: 'integrity_blur' | 'integrity_focus'; clientTs: number };
        index: number;
      } =>
        (item.event.type === 'integrity_blur' || item.event.type === 'integrity_focus') &&
        Number.isFinite(item.event.clientTs) &&
        item.event.clientTs >= 0,
    )
    .sort((a, b) => a.event.clientTs - b.event.clientTs || a.index - b.index);

  const normalized: Array<{ type: 'integrity_blur' | 'integrity_focus'; clientTs: number }> = [];
  const pairs: BlurFocusPair[] = [];

  let isBlurred = false;
  let lastTs = -1;

  for (const { event } of relevant) {
    if (event.type === 'integrity_blur') {
      if (isBlurred) {
        continue;
      }
      const ts = Math.max(Math.trunc(event.clientTs), lastTs + 1);
      lastTs = ts;
      isBlurred = true;
      normalized.push({ type: 'integrity_blur', clientTs: ts });
      pairs.push({ blurTs: ts, focusTs: null, durationMs: null });
    } else {
      if (!isBlurred) {
        continue;
      }
      const currentPair = pairs[pairs.length - 1];
      if (!currentPair) {
        continue;
      }
      const ts = Math.max(Math.trunc(event.clientTs), currentPair.blurTs + 1, lastTs + 1);
      lastTs = ts;
      isBlurred = false;
      normalized.push({ type: 'integrity_focus', clientTs: ts });
      currentPair.focusTs = ts;
      currentPair.durationMs = ts - currentPair.blurTs;
    }
  }

  return {
    events: normalized,
    pairs,
    tabSwitchCount: pairs.length,
  };
}
