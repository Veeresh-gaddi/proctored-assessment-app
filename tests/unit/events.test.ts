import { describe, expect, it } from 'vitest';
import { MAX_EVENT_PAYLOAD_BYTES } from '@/core/config';
import { normalizeEvent, pairBlurFocus, safeParseEvent } from '@/core/events';

describe('core/events', () => {
  it('accepts valid events for all supported types', () => {
    const blur = normalizeEvent({
      type: 'integrity_blur',
      clientTs: 1000,
      payload: { source: 'visibilitychange' },
    });
    expect(blur.ok).toBe(true);

    const focus = normalizeEvent({
      type: 'integrity_focus',
      clientTs: 1500,
      payload: { source: 'window' },
    });
    expect(focus.ok).toBe(true);

    const paste = normalizeEvent({
      type: 'clipboard_paste',
      clientTs: 2000,
      payload: { length: 0, ts: 2000, blocked: false },
    });
    expect(paste.ok).toBe(true);

    const snapshot = normalizeEvent({
      type: 'snapshot',
      clientTs: 3000,
      payload: {
        mode: 'canvas',
        thumbnailDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        hash: 'deadbeef',
        width: 160,
        height: 90,
      },
    });
    expect(snapshot.ok).toBe(true);

    const legacyWebcamSnapshot = safeParseEvent({
      id: 'snap-webcam-1',
      type: 'snapshot',
      clientTs: 3100,
      serverTs: 3105,
      payload: JSON.stringify({
        mode: 'webcam',
        hash: 'cafebabe',
        width: 160,
        height: 90,
      }),
    });
    expect(legacyWebcamSnapshot.ok).toBe(true);
  });

  it('rejects unknown types, negative length, missing fields, and oversized payloads', () => {
    expect(normalizeEvent({ type: 'mouse_move', clientTs: 1000, payload: {} }).ok).toBe(false);
    expect(
      normalizeEvent({ type: 'clipboard_paste', clientTs: 1000, payload: { length: -5 } }).ok,
    ).toBe(false);
    expect(normalizeEvent({ type: 'clipboard_paste', payload: { length: 10 } }).ok).toBe(false);
    expect(normalizeEvent({ type: 'snapshot', clientTs: 1000, payload: {} }).ok).toBe(false);

    const oversizedString = 'a'.repeat(MAX_EVENT_PAYLOAD_BYTES + 100);
    const oversized = normalizeEvent({
      type: 'integrity_blur',
      clientTs: 1000,
      payload: { reason: oversizedString },
    });
    expect(oversized.ok).toBe(false);
  });

  it('safeParseEvent never throws on corrupt payloads, missing fields, or unknown types', () => {
    const badJson = safeParseEvent({
      id: 'evt-1',
      type: 'clipboard_paste',
      clientTs: 1000,
      serverTs: 1005,
      payload: '{"length": ',
    });
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error).toContain('Malformed JSON');
    }

    const badType = safeParseEvent({
      id: 'evt-2',
      type: 'corrupt_type',
      clientTs: 1000,
      serverTs: 1005,
      payload: '{}',
    });
    expect(badType.ok).toBe(false);

    const nullInput = safeParseEvent({
      id: null,
      type: undefined,
      clientTs: Number.NaN,
      serverTs: undefined,
      payload: null,
    });
    expect(nullInput.ok).toBe(false);
  });

  it('pairs rapid alternating blur/focus events and dedupes duplicate signals without overlapping timestamps', () => {
    const result = pairBlurFocus([
      { type: 'integrity_focus', clientTs: 900 }, // orphan leading focus -> ignored
      { type: 'integrity_blur', clientTs: 1000 }, // visibilitychange blur
      { type: 'integrity_blur', clientTs: 1000 }, // duplicate window blur at same ms -> deduped
      { type: 'integrity_focus', clientTs: 1000 }, // rapid focus at same ms -> bumped > blurTs
      { type: 'integrity_focus', clientTs: 1001 }, // duplicate focus -> ignored
      { type: 'integrity_blur', clientTs: 1001 }, // rapid next blur at same ms as previous focus -> bumped > prev focus
      { type: 'integrity_focus', clientTs: 1200 },
    ]);

    expect(result.tabSwitchCount).toBe(2);
    expect(result.events).toEqual([
      { type: 'integrity_blur', clientTs: 1000 },
      { type: 'integrity_focus', clientTs: 1001 },
      { type: 'integrity_blur', clientTs: 1002 },
      { type: 'integrity_focus', clientTs: 1200 },
    ]);
    expect(result.pairs).toEqual([
      { blurTs: 1000, focusTs: 1001, durationMs: 1 },
      { blurTs: 1002, focusTs: 1200, durationMs: 198 },
    ]);
  });
});
