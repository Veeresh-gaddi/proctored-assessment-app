import { LARGE_PASTE_THRESHOLD, MAX_TAB_SWITCHES } from './config';
import { safeParseEvent } from './events';
import type { ClipboardPastePayload, FlagSummary, SafeParsedEvent } from './types';

export interface FlagInputEvent {
  id?: unknown;
  type?: unknown;
  clientTs?: unknown;
  serverTs?: unknown;
  payload?: unknown;
}

/**
 * Aggregates integrity flags for a session's event log using configured thresholds.
 * Unreadable or corrupt events are safely skipped without throwing.
 */
export function aggregateFlags(
  events: ReadonlyArray<FlagInputEvent | SafeParsedEvent>,
  options?: { late?: boolean },
): FlagSummary {
  let tabSwitches = 0;
  let largePastes = 0;
  const reasons: string[] = [];

  for (const item of events) {
    const parsed: SafeParsedEvent =
      'ok' in item && typeof item.ok === 'boolean'
        ? (item as SafeParsedEvent)
        : safeParseEvent(item);

    if (!parsed.ok) {
      continue;
    }

    if (parsed.type === 'integrity_blur') {
      tabSwitches += 1;
    } else if (parsed.type === 'clipboard_paste') {
      const pastePayload = parsed.payload as ClipboardPastePayload;
      if (pastePayload.length > LARGE_PASTE_THRESHOLD) {
        largePastes += 1;
        reasons.push(`Large paste detected (${pastePayload.length} chars)`);
      }
    }
  }

  let totalFlags = largePastes;

  if (tabSwitches > MAX_TAB_SWITCHES) {
    totalFlags += 1;
    reasons.unshift(`More than ${MAX_TAB_SWITCHES} tab switches (${tabSwitches})`);
  }

  if (options?.late) {
    totalFlags += 1;
    reasons.push('Late submission (beyond grace period)');
  }

  return {
    tabSwitches,
    largePastes,
    totalFlags,
    flagged: totalFlags > 0,
    reasons,
  };
}
