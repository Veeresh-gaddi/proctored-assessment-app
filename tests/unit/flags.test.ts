import { describe, expect, it } from 'vitest';
import { LARGE_PASTE_THRESHOLD, MAX_TAB_SWITCHES } from '@/core/config';
import { aggregateFlags } from '@/core/flags';

describe('core/flags', () => {
  it('returns unflagged summary for zero events', () => {
    expect(aggregateFlags([])).toEqual({
      tabSwitches: 0,
      largePastes: 0,
      totalFlags: 0,
      flagged: false,
      reasons: [],
    });
  });

  it('does not flag exactly MAX_TAB_SWITCHES (3) but flags 4 tab switches', () => {
    const threeSwitches = Array.from({ length: MAX_TAB_SWITCHES }, (_, i) => ({
      id: `e-${i}`,
      type: 'integrity_blur',
      clientTs: 1000 + i * 100,
      serverTs: 1000 + i * 100,
      payload: '{}',
    }));

    const threeResult = aggregateFlags(threeSwitches);
    expect(threeResult.tabSwitches).toBe(3);
    expect(threeResult.flagged).toBe(false);
    expect(threeResult.totalFlags).toBe(0);
    expect(threeResult.reasons).toEqual([]);

    const fourSwitches = [
      ...threeSwitches,
      {
        id: 'e-3',
        type: 'integrity_blur',
        clientTs: 1400,
        serverTs: 1400,
        payload: '{}',
      },
    ];
    const fourResult = aggregateFlags(fourSwitches);
    expect(fourResult.tabSwitches).toBe(4);
    expect(fourResult.flagged).toBe(true);
    expect(fourResult.totalFlags).toBe(1);
    expect(fourResult.reasons).toEqual(['More than 3 tab switches (4)']);
  });

  it('does not flag paste of 100 chars but flags paste of 101 chars', () => {
    const exactBoundary = aggregateFlags([
      {
        id: 'p-100',
        type: 'clipboard_paste',
        clientTs: 2000,
        serverTs: 2000,
        payload: JSON.stringify({ length: LARGE_PASTE_THRESHOLD }),
      },
    ]);
    expect(exactBoundary.largePastes).toBe(0);
    expect(exactBoundary.flagged).toBe(false);

    const overBoundary = aggregateFlags([
      {
        id: 'p-101',
        type: 'clipboard_paste',
        clientTs: 2100,
        serverTs: 2100,
        payload: JSON.stringify({ length: LARGE_PASTE_THRESHOLD + 1 }),
      },
    ]);
    expect(overBoundary.largePastes).toBe(1);
    expect(overBoundary.flagged).toBe(true);
    expect(overBoundary.totalFlags).toBe(1);
    expect(overBoundary.reasons).toEqual(['Large paste detected (101 chars)']);
  });

  it('aggregates mixed events, late flag, and safely ignores corrupt events', () => {
    const result = aggregateFlags(
      [
        { id: '1', type: 'integrity_blur', clientTs: 100, serverTs: 100, payload: '{}' },
        { id: '2', type: 'integrity_focus', clientTs: 200, serverTs: 200, payload: '{}' },
        { id: '3', type: 'integrity_blur', clientTs: 300, serverTs: 300, payload: '{}' },
        { id: '4', type: 'integrity_blur', clientTs: 400, serverTs: 400, payload: '{}' },
        { id: '5', type: 'integrity_blur', clientTs: 500, serverTs: 500, payload: '{}' },
        {
          id: '6',
          type: 'clipboard_paste',
          clientTs: 600,
          serverTs: 600,
          payload: JSON.stringify({ length: 42 }),
        },
        {
          id: '7',
          type: 'clipboard_paste',
          clientTs: 700,
          serverTs: 700,
          payload: JSON.stringify({ length: 250 }),
        },
        {
          id: '8',
          type: 'snapshot',
          clientTs: 800,
          serverTs: 800,
          payload: JSON.stringify({ mode: 'canvas', hash: 'abc123' }),
        },
        {
          id: '9',
          type: 'clipboard_paste',
          clientTs: 900,
          serverTs: 900,
          payload: '{broken-json',
        },
      ],
      { late: true },
    );

    expect(result.tabSwitches).toBe(4);
    expect(result.largePastes).toBe(1);
    expect(result.totalFlags).toBe(3);
    expect(result.flagged).toBe(true);
    expect(result.reasons).toEqual([
      'More than 3 tab switches (4)',
      'Large paste detected (250 chars)',
      'Late submission (beyond grace period)',
    ]);
  });
});
