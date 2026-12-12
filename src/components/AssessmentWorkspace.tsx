'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  classifyCameraFailure,
  resolveSnapshotMode,
  resolveStateOnTrackEnded,
  type CameraFailureDetail,
  type CameraPermissionState,
} from '@/core/camera';
import {
  ASSESSMENT_QUESTION,
  AUTOSAVE_INTERVAL_MS,
  EVENT_FLUSH_INTERVAL_MS,
  MAX_EVENT_BATCH,
  SNAPSHOT_INTERVAL_MS,
} from '@/core/config';
import type { NormalizedClientEvent, SessionStatus } from '@/core/types';
import { CameraPermission } from './CameraPermission';
import { CodeEditor } from './CodeEditor';
import { CountdownTimer } from './CountdownTimer';
import {
  clearPendingSubmit,
  loadDraftCode,
  loadPendingSubmit,
  loadQueuedEvents,
  loadSessionCredentials,
  saveDraftCode,
  savePendingSubmit,
  saveQueuedEvents,
  saveSessionCredentials,
} from './storage';

interface LoadedSessionState {
  sessionId: string;
  token: string;
  name: string;
  email: string;
  status: SessionStatus;
  startedAt: number;
  deadlineAt: number;
  serverOffsetMs: number;
  submittedAt: number | null;
  late: boolean;
}

function computeSimpleHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState < 1) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('loadedmetadata', done);
        window.clearTimeout(timeoutId);
        resolve();
      };
      const timeoutId = window.setTimeout(done, 1000);
      video.addEventListener('loadedmetadata', done);
    });
  }
  await Promise.race([
    video.play().catch(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, 1000)),
  ]);
  if (video.readyState < 2 || video.videoWidth === 0) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('loadeddata', done);
        video.removeEventListener('canplay', done);
        window.clearTimeout(timeoutId);
        resolve();
      };
      const timeoutId = window.setTimeout(done, 1000);
      video.addEventListener('loadeddata', done);
      video.addEventListener('canplay', done);
    });
  }
}

interface AssessmentWorkspaceProps {
  snapshotIntervalMs?: number;
}

export function AssessmentWorkspace({
  snapshotIntervalMs = SNAPSHOT_INTERVAL_MS,
}: AssessmentWorkspaceProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [session, setSession] = useState<LoadedSessionState | null>(null);
  const [code, setCode] = useState<string>(ASSESSMENT_QUESTION.starterCode);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEditorLocked, setIsEditorLocked] = useState(false);
  const [networkRetryBanner, setNetworkRetryBanner] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [cameraState, setCameraState] = useState<CameraPermissionState>('idle');
  const [cameraFailure, setCameraFailure] = useState<CameraFailureDetail | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const queueRef = useRef<NormalizedClientEvent[]>([]);
  const isFlushingRef = useRef(false);
  const isBlurredRef = useRef(false);
  const lastTelemetryTsRef = useRef(0);
  const sessionRef = useRef<LoadedSessionState | null>(null);
  const cameraStateRef = useRef<CameraPermissionState>('idle');
  const cameraFailureRef = useRef<CameraFailureDetail | null>(null);
  const enableAttemptRef = useRef(0);
  const intentionalStopRef = useRef(false);
  const unmountedRef = useRef(false);
  const codeRef = useRef(code);
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const isSubmittedRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const isSubmitInFlightRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    sessionRef.current = session;
    isSubmittedRef.current = session?.status === 'submitted';
  }, [session]);

  useEffect(() => {
    cameraStateRef.current = cameraState;
  }, [cameraState]);

  useEffect(() => {
    cameraFailureRef.current = cameraFailure;
  }, [cameraFailure]);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  const stopMediaStream = useCallback(() => {
    intentionalStopRef.current = true;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    intentionalStopRef.current = false;
  }, []);

  const handleEnableCamera = useCallback(async () => {
    const attemptId = ++enableAttemptRef.current;
    setCameraFailure(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      const detail: CameraFailureDetail = {
        reason: 'UnsupportedError',
        errorName: 'UnsupportedError',
        message:
          'navigator.mediaDevices.getUserMedia is unavailable (unsupported or insecure context)',
      };
      console.warn(`[camera] ${detail.errorName}: ${detail.message}`);
      setCameraFailure(detail);
      setCameraState('unavailable');
      return;
    }

    setCameraState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const currentSession = sessionRef.current;
      if (
        attemptId !== enableAttemptRef.current ||
        unmountedRef.current ||
        isSubmittedRef.current ||
        !currentSession ||
        currentSession.status !== 'in_progress'
      ) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      stopMediaStream();
      streamRef.current = stream;

      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (intentionalStopRef.current || unmountedRef.current) return;
          stopMediaStream();
          setCameraFailure({
            reason: 'NotReadableError',
            errorName: 'TrackEnded',
            message: 'Camera video track ended unexpectedly',
          });
          setCameraState((prev) => resolveStateOnTrackEnded(prev));
        });
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await waitForVideoReady(videoRef.current);
      }

      if (
        attemptId !== enableAttemptRef.current ||
        unmountedRef.current ||
        isSubmittedRef.current ||
        sessionRef.current?.status !== 'in_progress'
      ) {
        stopMediaStream();
        return;
      }

      setCameraFailure(null);
      setCameraState('active');
    } catch (err) {
      const detail = classifyCameraFailure(err);
      console.warn(`[camera] ${detail.errorName}: ${detail.message}`);
      stopMediaStream();
      if (!unmountedRef.current && attemptId === enableAttemptRef.current) {
        setCameraFailure(detail);
        setCameraState('unavailable');
      }
    }
  }, [stopMediaStream]);

  const enqueueEvent = useCallback((event: NormalizedClientEvent) => {
    const activeSession = sessionRef.current;
    if (!activeSession || isSubmittedRef.current) return;
    const nextQueue = [...queueRef.current, event];
    queueRef.current = nextQueue;
    saveQueuedEvents(activeSession.sessionId, nextQueue);
  }, []);

  const flushEvents = useCallback(async (keepalive = false) => {
    const activeSession = sessionRef.current;
    if (!activeSession || isSubmittedRef.current) return;
    if (isFlushingRef.current || queueRef.current.length === 0) return;

    isFlushingRef.current = true;
    try {
      while (queueRef.current.length > 0 && !isSubmittedRef.current) {
        const batch = queueRef.current.slice(0, MAX_EVENT_BATCH);
        const response = await fetch('/api/sessions/events', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeSession.token}`,
          },
          body: JSON.stringify({ events: batch }),
          keepalive,
        });

        if (response.ok) {
          queueRef.current = queueRef.current.slice(batch.length);
          saveQueuedEvents(activeSession.sessionId, queueRef.current);
          if (keepalive) break;
        } else if (response.status === 401 || response.status === 403 || response.status === 409) {
          queueRef.current = [];
          saveQueuedEvents(activeSession.sessionId, []);
          break;
        } else {
          break;
        }
      }
    } catch {
      // Network unavailable; keep events queued for retry
    } finally {
      isFlushingRef.current = false;
    }
  }, []);

  const performSubmit = useCallback(
    async (submittedCode: string, options?: { isRetry?: boolean }) => {
      const activeSession = sessionRef.current;
      if (!activeSession || isSubmittedRef.current || isSubmitInFlightRef.current) return;
      if (!options?.isRetry && isSubmittingRef.current) return;

      isSubmittingRef.current = true;
      isSubmitInFlightRef.current = true;
      setIsEditorLocked(true);
      setIsSubmitting(true);
      savePendingSubmit(activeSession.sessionId, submittedCode);
      saveDraftCode(activeSession.sessionId, submittedCode);

      await flushEvents(false);

      try {
        const response = await fetch('/api/sessions/submit', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeSession.token}`,
          },
          body: JSON.stringify({ code: submittedCode }),
        });

        const data = (await response.json().catch(() => ({}))) as {
          submittedAt?: number;
          late?: boolean;
          error?: { message?: string };
        };

        if (response.ok) {
          if (retryTimerRef.current !== null) {
            window.clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
          }
          isSubmittedRef.current = true;
          isSubmittingRef.current = false;
          clearPendingSubmit(activeSession.sessionId);
          setNetworkRetryBanner(null);
          setSubmitNotice(
            data.late
              ? 'Submitted after grace window (marked late).'
              : 'Assessment submitted successfully.',
          );
          stopMediaStream();
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'submitted',
                  submittedAt: data.submittedAt ?? Date.now(),
                  late: Boolean(data.late),
                }
              : prev,
          );
          setIsSubmitting(false);
          return;
        }

        if (response.status === 409) {
          if (retryTimerRef.current !== null) {
            window.clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
          }
          isSubmittedRef.current = true;
          isSubmittingRef.current = false;
          clearPendingSubmit(activeSession.sessionId);
          setNetworkRetryBanner(null);
          setSubmitNotice('Already submitted — your earlier submission is safely recorded.');
          stopMediaStream();
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'submitted',
                  submittedAt: data.submittedAt ?? prev.submittedAt ?? Date.now(),
                }
              : prev,
          );
          setIsSubmitting(false);
          return;
        }

        setNetworkRetryBanner(
          data.error?.message ?? 'Submission error. Please wait while retrying...',
        );
      } catch {
        setNetworkRetryBanner(
          'Network issue, retrying... Your code is saved locally and will submit automatically when reconnected.',
        );
      } finally {
        isSubmitInFlightRef.current = false;
      }

      const attempt = retryAttemptRef.current + 1;
      retryAttemptRef.current = attempt;
      const delayMs = Math.min(15_000, 1000 * 2 ** Math.min(attempt, 4));
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      retryTimerRef.current = window.setTimeout(() => {
        void performSubmit(codeRef.current, { isRetry: true });
      }, delayMs);
    },
    [flushEvents, stopMediaStream],
  );

  // Hydrate session state from server on mount
  useEffect(() => {
    const creds = loadSessionCredentials();
    if (!creds) {
      setLoadError('No active assessment session found. Please complete onboarding first.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    fetch('/api/sessions/state', {
      headers: { Authorization: `Bearer ${creds.token}` },
    })
      .then(async (res) => {
        const data = (await res.json()) as {
          sessionId?: string;
          name?: string;
          email?: string;
          status?: SessionStatus;
          startedAt?: number;
          deadlineAt?: number;
          serverNow?: number;
          submittedAt?: number | null;
          late?: boolean;
          code?: string | null;
          error?: { message?: string };
        };
        if (!res.ok || !data.sessionId || !data.startedAt || !data.deadlineAt || !data.status) {
          throw new Error(data.error?.message ?? 'Could not restore assessment session.');
        }

        const serverOffsetMs =
          typeof data.serverNow === 'number' ? data.serverNow - Date.now() : creds.serverOffsetMs;
        saveSessionCredentials({
          ...creds,
          serverOffsetMs,
        });

        const hydrated: LoadedSessionState = {
          sessionId: data.sessionId,
          token: creds.token,
          name: data.name ?? 'Candidate',
          email: data.email ?? '',
          status: data.status,
          startedAt: data.startedAt,
          deadlineAt: data.deadlineAt,
          serverOffsetMs,
          submittedAt: data.submittedAt ?? null,
          late: Boolean(data.late),
        };

        if (cancelled) return;
        setSession(hydrated);
        sessionRef.current = hydrated;

        if (data.status === 'submitted') {
          setCode(data.code ?? loadDraftCode(data.sessionId) ?? ASSESSMENT_QUESTION.starterCode);
          setIsEditorLocked(true);
          setSubmitNotice('Already submitted — your solution is locked.');
        } else {
          const savedDraft = loadDraftCode(data.sessionId);
          setCode(savedDraft ?? data.code ?? ASSESSMENT_QUESTION.starterCode);
          queueRef.current = loadQueuedEvents(data.sessionId);

          const pendingCode = loadPendingSubmit(data.sessionId);
          if (pendingCode !== null) {
            setCode(pendingCode);
            void performSubmit(pendingCode, { isRetry: true });
          }
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load session.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [performSubmit]);

  // Retry pending submit immediately when network comes back online
  useEffect(() => {
    const handleOnline = () => {
      const activeSession = sessionRef.current;
      if (!activeSession || isSubmittedRef.current) return;
      if (loadPendingSubmit(activeSession.sessionId) !== null) {
        void performSubmit(codeRef.current, { isRetry: true });
      } else {
        void flushEvents(false);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [flushEvents, performSubmit]);

  // Cleanup retry timer and camera tracks on unmount (Strict Mode safe)
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      enableAttemptRef.current += 1;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      stopMediaStream();
    };
  }, [stopMediaStream]);

  // Stop camera tracks whenever session is no longer in_progress
  useEffect(() => {
    if (session && session.status !== 'in_progress') {
      enableAttemptRef.current += 1;
      stopMediaStream();
    }
  }, [session, stopMediaStream]);

  // Watch browser camera permission changes where supported
  useEffect(() => {
    if (!session || session.status !== 'in_progress') return;
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;

    let cancelled = false;
    let permissionStatus: PermissionStatus | null = null;

    const applyPermissionState = (permState: PermissionState) => {
      if (cancelled || unmountedRef.current) return;
      if (permState === 'denied') {
        enableAttemptRef.current += 1;
        stopMediaStream();
        setCameraFailure({
          reason: 'NotAllowedError',
          errorName: 'NotAllowedError',
          message: 'Camera permission is blocked in browser site settings',
        });
        setCameraState('unavailable');
      } else if (
        cameraStateRef.current === 'unavailable' &&
        cameraFailureRef.current?.reason === 'NotAllowedError'
      ) {
        setCameraFailure(null);
        setCameraState('idle');
      }
    };

    const handleChange = () => {
      if (permissionStatus) {
        applyPermissionState(permissionStatus.state);
      }
    };

    try {
      void navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          if (cancelled) return;
          permissionStatus = status;
          applyPermissionState(status.state);
          status.addEventListener('change', handleChange);
        })
        .catch(() => undefined);
    } catch {
      // Unsupported permission query name (e.g. Safari)
    }

    return () => {
      cancelled = true;
      permissionStatus?.removeEventListener('change', handleChange);
    };
  }, [session, stopMediaStream]);

  // Autosave draft periodically
  useEffect(() => {
    if (!session || session.status === 'submitted') return;
    const interval = window.setInterval(() => {
      saveDraftCode(session.sessionId, codeRef.current);
      setLastSavedAt(Date.now());
    }, AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [session]);

  // Telemetry: deduplicated visibilitychange + blur/focus, 30s snapshots, 5s queue flush + unload
  useEffect(() => {
    if (!session || session.status !== 'in_progress') return;

    const recordBlur = (source: string) => {
      if (isBlurredRef.current || isSubmittedRef.current) return;
      isBlurredRef.current = true;
      const ts = Math.max(Date.now(), lastTelemetryTsRef.current + 1);
      lastTelemetryTsRef.current = ts;
      enqueueEvent({
        type: 'integrity_blur',
        clientTs: ts,
        payload: { source, ts },
      });
    };

    const recordFocus = (source: string) => {
      if (!isBlurredRef.current || document.hidden || isSubmittedRef.current) return;
      isBlurredRef.current = false;
      const ts = Math.max(Date.now(), lastTelemetryTsRef.current + 1);
      lastTelemetryTsRef.current = ts;
      enqueueEvent({
        type: 'integrity_focus',
        clientTs: ts,
        payload: { source, ts },
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        recordBlur('visibilitychange');
      } else if (document.visibilityState === 'visible') {
        recordFocus('visibilitychange');
      }
    };

    const onWindowBlur = () => recordBlur('window_blur');
    const onWindowFocus = () => recordFocus('window_focus');

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);

    const captureSnapshot = () => {
      if (isSubmittedRef.current || sessionRef.current?.status !== 'in_progress') return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 90;
        const ctx = canvas.getContext('2d');
        const ts = Math.max(Date.now(), lastTelemetryTsRef.current + 1);
        lastTelemetryTsRef.current = ts;

        const hasLiveVideoTrack = Boolean(
          streamRef.current?.getVideoTracks().some((track) => track.readyState === 'live'),
        );
        const videoReady = Boolean(
          videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0,
        );
        const mode = resolveSnapshotMode({
          permissionState: cameraStateRef.current,
          hasLiveVideoTrack,
          videoReady,
        });

        if (ctx) {
          if (mode === 'webcam' && videoRef.current) {
            ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          } else {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#38bdf8';
            ctx.font = 'bold 11px monospace';
            ctx.fillText('PROCTORED SESSION', 12, 32);
          }
          ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
          ctx.fillRect(0, canvas.height - 22, canvas.width, 22);
          ctx.fillStyle = '#f8fafc';
          ctx.font = '10px monospace';
          ctx.fillText(new Date(ts).toISOString().slice(11, 19) + ' UTC', 8, canvas.height - 7);
        }

        const dataUrl = canvas.toDataURL('image/jpeg', 0.45);
        const thumbnailDataUrl = dataUrl.length <= 12_000 ? dataUrl : undefined;
        enqueueEvent({
          type: 'snapshot',
          clientTs: ts,
          payload: {
            ts,
            mode,
            width: canvas.width,
            height: canvas.height,
            hash: computeSimpleHash(dataUrl),
            ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
          },
        });
      } catch {
        // Never crash telemetry on canvas failure
      }
    };

    const snapshotTimer = window.setInterval(captureSnapshot, snapshotIntervalMs);
    const flushTimer = window.setInterval(() => {
      void flushEvents(false);
    }, EVENT_FLUSH_INTERVAL_MS);

    const handlePageHide = () => {
      saveDraftCode(session.sessionId, codeRef.current);
      void flushEvents(true);
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.clearInterval(snapshotTimer);
      window.clearInterval(flushTimer);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
    };
  }, [session, enqueueEvent, flushEvents, snapshotIntervalMs]);

  const handlePasteCapture = useCallback(
    (info: { length: number; blocked: boolean }) => {
      if (!sessionRef.current || isSubmittedRef.current) return;
      const ts = Math.max(Date.now(), lastTelemetryTsRef.current + 1);
      lastTelemetryTsRef.current = ts;
      enqueueEvent({
        type: 'clipboard_paste',
        clientTs: ts,
        payload: {
          length: info.length,
          ts,
          blocked: info.blocked,
        },
      });
    },
    [enqueueEvent],
  );

  const handleAutoExpire = useCallback(() => {
    const activeSession = sessionRef.current;
    if (
      !activeSession ||
      activeSession.status !== 'in_progress' ||
      isSubmittedRef.current ||
      isSubmittingRef.current ||
      isSubmitInFlightRef.current
    ) {
      return;
    }
    setIsEditorLocked(true);
    stopMediaStream();
    void performSubmit(codeRef.current);
  }, [performSubmit, stopMediaStream]);

  if (loading) {
    return (
      <div className="container-narrow">
        <div className="card">Loading assessment session...</div>
      </div>
    );
  }

  if (loadError || !session) {
    return (
      <div className="container-narrow">
        <div className="card">
          <h1 className="card-title">Session Unavailable</h1>
          <p className="card-subtitle">{loadError ?? 'Unable to load assessment.'}</p>
          <Link href="/" className="btn btn-primary">
            Return to Onboarding
          </Link>
        </div>
      </div>
    );
  }

  const isSubmitted = session.status === 'submitted';

  return (
    <div className="page-shell">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '2px',
          height: '2px',
          opacity: 0.01,
          pointerEvents: 'none',
        }}
        aria-hidden="true"
      />

      <header className="assessment-header">
        <div className="brand">
          <span>Proctored Technical Assessment</span>
          <span className="muted" style={{ fontWeight: 400, fontSize: '0.88rem' }}>
            {session.name} ({session.email})
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {session.status === 'in_progress' ? (
            <>
              <span className="monitoring-pill" data-testid="monitoring-indicator">
                <span className="pulse-dot" aria-hidden="true" />
                Monitoring active ({cameraState === 'active' ? 'camera active' : 'placeholder'})
              </span>
              <CountdownTimer
                deadlineAt={session.deadlineAt}
                serverOffsetMs={session.serverOffsetMs}
                active={session.status === 'in_progress'}
                onExpire={handleAutoExpire}
              />
            </>
          ) : (
            <span className="badge badge-submitted" data-testid="completed-badge">
              Completed
            </span>
          )}
        </div>
      </header>

      {session.status === 'in_progress' && (
        <CameraPermission
          state={cameraState}
          failure={cameraFailure}
          disabled={isSubmitting || isEditorLocked}
          onEnableClick={() => void handleEnableCamera()}
        />
      )}

      {networkRetryBanner && (
        <div className="container" style={{ paddingBottom: 0 }}>
          <div className="banner banner-warning" role="alert" data-testid="network-retry-banner">
            {networkRetryBanner}
          </div>
        </div>
      )}

      {isSubmitted ? (
        <main className="container-narrow">
          <div className="card" data-testid="submission-confirmation">
            <span className="badge badge-submitted" style={{ marginBottom: '0.75rem' }}>
              Submitted
            </span>
            <h1 className="card-title">Assessment Submitted</h1>
            <p className="card-subtitle">
              {submitNotice ?? 'Your solution has been recorded and locked.'}
            </p>
            <div className="meta-row" style={{ marginBottom: '1rem' }}>
              <span>
                <strong>Submitted at:</strong>{' '}
                {session.submittedAt ? new Date(session.submittedAt).toLocaleString() : 'Recorded'}
              </span>
              {session.late && <span className="badge badge-warning">Late submission</span>}
            </div>
            <pre className="code-viewer">{code}</pre>
          </div>
        </main>
      ) : (
        <main className="workspace-grid">
          <section className="card" aria-labelledby="question-heading">
            <span className="badge badge-neutral" style={{ marginBottom: '0.6rem' }}>
              Question 1 of 1
            </span>
            <h1 id="question-heading" className="card-title">
              {ASSESSMENT_QUESTION.title}
            </h1>
            <p style={{ fontSize: '1rem', marginTop: '0.75rem' }}>{ASSESSMENT_QUESTION.prompt}</p>
            <div
              style={{
                marginTop: '1.25rem',
                padding: '0.85rem',
                background: 'var(--surface-muted)',
                borderRadius: '8px',
                fontSize: '0.88rem',
              }}
            >
              <strong>Examples</strong>
              <ul style={{ margin: '0.4rem 0 0 1.1rem', padding: 0 }}>
                <li>
                  <code>&quot;swiss&quot;</code> → <code>&quot;w&quot;</code>
                </li>
                <li>
                  <code>&quot;aabbcc&quot;</code> → <code>null</code>
                </li>
                <li>
                  <code>&quot;&quot;</code> → <code>null</code>
                </li>
              </ul>
            </div>
          </section>

          <section className="card editor-panel">
            <div className="editor-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <span className="badge badge-neutral">{ASSESSMENT_QUESTION.language}</span>
                {lastSavedAt && (
                  <span className="muted" style={{ fontSize: '0.8rem' }}>
                    Draft saved locally
                  </span>
                )}
              </div>

              <button
                type="button"
                className="btn btn-primary"
                data-testid="submit-button"
                disabled={isSubmitting || isEditorLocked}
                onClick={() => void performSubmit(code)}
              >
                {isSubmitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Submitting...
                  </>
                ) : (
                  'Submit Assessment'
                )}
              </button>
            </div>

            <CodeEditor
              value={code}
              readOnly={isEditorLocked || isSubmitting}
              onChange={(nextValue) => {
                setCode(nextValue);
                saveDraftCode(session.sessionId, nextValue);
              }}
              onPasteCaptureInfo={handlePasteCapture}
            />
          </section>
        </main>
      )}
    </div>
  );
}
