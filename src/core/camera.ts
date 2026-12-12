/**
 * Pure camera permission & snapshot mode fallback decisions (zero I/O).
 */

import { SNAPSHOT_INTERVAL_MS } from './config';

export type CameraPermissionState = 'idle' | 'requesting' | 'active' | 'unavailable';

export type CameraFailureReason =
  'NotAllowedError' | 'NotFoundError' | 'NotReadableError' | 'UnsupportedError' | 'UnknownError';

export interface SnapshotCaptureSource {
  permissionState: CameraPermissionState;
  hasLiveVideoTrack: boolean;
  videoReady: boolean;
}

/**
 * Classifies a getUserMedia / MediaDevices failure without throwing.
 */
export function classifyCameraError(error: unknown): CameraFailureReason {
  if (!error || typeof error !== 'object') {
    return 'UnknownError';
  }
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'NotAllowedError';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'NotFoundError';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'NotReadableError';
  }
  if (name === 'UnsupportedError' || name === 'TypeError') {
    return 'UnsupportedError';
  }
  return 'UnknownError';
}

/**
 * Returns the exact user-facing status line for the current camera state.
 */
export function getCameraStatusLabel(state: CameraPermissionState): string {
  switch (state) {
    case 'active':
      return 'Camera: active';
    case 'unavailable':
      return 'Camera: blocked or unavailable (using placeholder snapshots)';
    case 'idle':
    case 'requesting':
      return 'Camera: not enabled (using placeholder snapshots)';
  }
}

/**
 * Decides whether a snapshot should capture from the live webcam stream
 * or fall back to the synthetic canvas placeholder.
 */
export function resolveSnapshotMode(source: SnapshotCaptureSource): 'webcam' | 'canvas' {
  if (source.permissionState === 'active' && source.hasLiveVideoTrack && source.videoReady) {
    return 'webcam';
  }
  return 'canvas';
}

/**
 * Transitions camera state when an active video track ends unexpectedly.
 */
export function resolveStateOnTrackEnded(current: CameraPermissionState): CameraPermissionState {
  if (current === 'active') {
    return 'unavailable';
  }
  return current;
}

/**
 * Resolves snapshot interval from an optional test-only override string,
 * defaulting to SNAPSHOT_INTERVAL_MS (30,000 ms).
 */
export function resolveSnapshotIntervalMs(overrideRaw?: string): number {
  if (!overrideRaw) {
    return SNAPSHOT_INTERVAL_MS;
  }
  const parsed = Number(overrideRaw);
  if (!Number.isFinite(parsed) || parsed < 200) {
    return SNAPSHOT_INTERVAL_MS;
  }
  return Math.trunc(parsed);
}
