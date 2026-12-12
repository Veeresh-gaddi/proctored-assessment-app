/**
 * Pure camera permission & snapshot mode fallback decisions (zero I/O).
 */

import { SNAPSHOT_INTERVAL_MS } from './config';

export type CameraPermissionState = 'idle' | 'requesting' | 'active' | 'unavailable';

export type CameraFailureReason =
  'NotAllowedError' | 'NotFoundError' | 'NotReadableError' | 'UnsupportedError' | 'UnknownError';

export interface CameraFailureDetail {
  reason: CameraFailureReason;
  errorName: string;
  message: string;
}

export interface SnapshotCaptureSource {
  permissionState: CameraPermissionState;
  hasLiveVideoTrack: boolean;
  videoReady: boolean;
}

/**
 * Classifies a getUserMedia / MediaDevices failure into a normalized reason without throwing.
 */
export function classifyCameraError(error: unknown): CameraFailureReason {
  return classifyCameraFailure(error).reason;
}

/**
 * Extracts normalized reason, error name, and message from a camera failure without throwing.
 */
export function classifyCameraFailure(error: unknown): CameraFailureDetail {
  if (!error || typeof error !== 'object') {
    return {
      reason: 'UnknownError',
      errorName: 'UnknownError',
      message: typeof error === 'string' ? error : 'Unknown camera error',
    };
  }
  const errorName =
    'name' in error && typeof error.name === 'string' && error.name.length > 0
      ? error.name
      : 'Error';
  const message =
    'message' in error && typeof error.message === 'string' && error.message.length > 0
      ? error.message
      : errorName;

  if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
    return { reason: 'NotAllowedError', errorName, message };
  }
  if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
    return { reason: 'NotFoundError', errorName, message };
  }
  if (errorName === 'NotReadableError' || errorName === 'TrackStartError') {
    return { reason: 'NotReadableError', errorName, message };
  }
  if (
    errorName === 'NotSupportedError' ||
    errorName === 'UnsupportedError' ||
    errorName === 'SecurityError' ||
    errorName === 'TypeError'
  ) {
    return { reason: 'UnsupportedError', errorName, message };
  }
  return { reason: 'UnknownError', errorName, message };
}

/**
 * Returns the exact user-facing status line for the current camera state and failure detail.
 */
export function getCameraStatusLabel(
  state: CameraPermissionState,
  failure?: CameraFailureDetail | null,
): string {
  switch (state) {
    case 'active':
      return 'Camera: active';
    case 'unavailable':
      if (!failure) {
        return 'Camera: blocked or unavailable (using placeholder snapshots)';
      }
      switch (failure.reason) {
        case 'NotAllowedError':
          return 'Camera: permission blocked (NotAllowedError) — using placeholder snapshots';
        case 'NotFoundError':
          return 'Camera: no camera found (NotFoundError) — using placeholder snapshots';
        case 'NotReadableError':
          return 'Camera: camera in use by another app (NotReadableError) — using placeholder snapshots';
        case 'UnsupportedError':
          return 'Camera: unsupported or insecure context — using placeholder snapshots';
        case 'UnknownError':
          return `Camera: unavailable (${failure.errorName}) — using placeholder snapshots`;
      }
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
