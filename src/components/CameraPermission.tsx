'use client';

import {
  getCameraStatusLabel,
  type CameraFailureDetail,
  type CameraPermissionState,
} from '@/core/camera';

interface CameraPermissionProps {
  state: CameraPermissionState;
  failure?: CameraFailureDetail | null;
  disabled?: boolean;
  onEnableClick: () => void;
}

/**
 * Optional, non-blocking camera permission control with live status feedback.
 * Camera only — no microphone or audio capture.
 */
export function CameraPermission({
  state,
  failure = null,
  disabled = false,
  onEnableClick,
}: CameraPermissionProps) {
  const statusLabel = getCameraStatusLabel(state, failure);
  const isRequesting = state === 'requesting';
  const isActive = state === 'active';

  return (
    <div className="camera-bar" data-testid="camera-permission-bar">
      <div className="camera-status-group">
        <span
          className={`badge ${isActive ? 'badge-submitted' : state === 'unavailable' ? 'badge-warning' : 'badge-neutral'}`}
          data-testid="camera-status"
        >
          {statusLabel}
        </span>
        {!isActive && (
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            Optional — assessment and timer continue without a camera.
          </span>
        )}
      </div>

      {!isActive && (
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="enable-camera-button"
          disabled={disabled || isRequesting}
          onClick={onEnableClick}
        >
          {isRequesting ? 'Requesting camera...' : 'Enable camera'}
        </button>
      )}
    </div>
  );
}
