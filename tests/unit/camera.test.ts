import { describe, expect, it } from 'vitest';
import {
  classifyCameraError,
  getCameraStatusLabel,
  resolveSnapshotIntervalMs,
  resolveSnapshotMode,
  resolveStateOnTrackEnded,
} from '@/core/camera';
import { SNAPSHOT_INTERVAL_MS } from '@/core/config';

describe('core/camera', () => {
  it('classifies camera errors safely without throwing', () => {
    expect(classifyCameraError({ name: 'NotAllowedError' })).toBe('NotAllowedError');
    expect(classifyCameraError({ name: 'NotFoundError' })).toBe('NotFoundError');
    expect(classifyCameraError({ name: 'NotReadableError' })).toBe('NotReadableError');
    expect(classifyCameraError({ name: 'UnsupportedError' })).toBe('UnsupportedError');
    expect(classifyCameraError(null)).toBe('UnknownError');
    expect(classifyCameraError('boom')).toBe('UnknownError');
  });

  it('returns the required status labels for each camera state', () => {
    expect(getCameraStatusLabel('idle')).toBe('Camera: not enabled (using placeholder snapshots)');
    expect(getCameraStatusLabel('requesting')).toBe(
      'Camera: not enabled (using placeholder snapshots)',
    );
    expect(getCameraStatusLabel('active')).toBe('Camera: active');
    expect(getCameraStatusLabel('unavailable')).toBe(
      'Camera: blocked or unavailable (using placeholder snapshots)',
    );
  });

  it('selects webcam mode only when active with a live track and ready video, else canvas fallback', () => {
    expect(
      resolveSnapshotMode({
        permissionState: 'active',
        hasLiveVideoTrack: true,
        videoReady: true,
      }),
    ).toBe('webcam');

    expect(
      resolveSnapshotMode({
        permissionState: 'idle',
        hasLiveVideoTrack: false,
        videoReady: false,
      }),
    ).toBe('canvas');

    expect(
      resolveSnapshotMode({
        permissionState: 'unavailable',
        hasLiveVideoTrack: false,
        videoReady: false,
      }),
    ).toBe('canvas');

    expect(
      resolveSnapshotMode({
        permissionState: 'active',
        hasLiveVideoTrack: false,
        videoReady: true,
      }),
    ).toBe('canvas');

    expect(
      resolveSnapshotMode({
        permissionState: 'active',
        hasLiveVideoTrack: true,
        videoReady: false,
      }),
    ).toBe('canvas');
  });

  it('falls back to unavailable when an active track ends unexpectedly', () => {
    expect(resolveStateOnTrackEnded('active')).toBe('unavailable');
    expect(resolveStateOnTrackEnded('idle')).toBe('idle');
    expect(resolveStateOnTrackEnded('unavailable')).toBe('unavailable');
  });

  it('resolves snapshot interval safely with default 30_000ms and valid test override', () => {
    expect(resolveSnapshotIntervalMs(undefined)).toBe(SNAPSHOT_INTERVAL_MS);
    expect(resolveSnapshotIntervalMs('')).toBe(SNAPSHOT_INTERVAL_MS);
    expect(resolveSnapshotIntervalMs('invalid')).toBe(SNAPSHOT_INTERVAL_MS);
    expect(resolveSnapshotIntervalMs('50')).toBe(SNAPSHOT_INTERVAL_MS);
    expect(resolveSnapshotIntervalMs('500')).toBe(500);
  });
});
