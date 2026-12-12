'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  ClipboardPastePayload,
  FlagSummary,
  SafeParsedEvent,
  SessionStatus,
  SnapshotPayload,
} from '@/core/types';
import { REVIEWER_SESSION_STORAGE_KEY } from './ReviewerDashboard';
import { SafeCodeBlock } from './SafeCodeBlock';

interface ReviewerDetailPayload {
  session: {
    id: string;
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
  };
  flags: FlagSummary;
  events: SafeParsedEvent[];
}

function formatRelativeTime(startedAt: number, eventTs: number): string {
  const diffMs = Math.max(0, eventTs - startedAt);
  const totalSeconds = Math.floor(diffMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const tenths = Math.floor((diffMs % 1000) / 100);
  return `+${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function eventStyle(event: SafeParsedEvent): {
  label: string;
  icon: string;
  className: string;
} {
  if (!event.ok) {
    return { label: 'Unreadable event', icon: '!', className: 'timeline-corrupt' };
  }
  switch (event.type) {
    case 'integrity_blur':
      return { label: 'Tab / Window Blur', icon: '↗', className: 'timeline-blur' };
    case 'integrity_focus':
      return { label: 'Tab / Window Focus', icon: '↙', className: 'timeline-focus' };
    case 'clipboard_paste':
      return { label: 'Clipboard Paste', icon: '📋', className: 'timeline-paste' };
    case 'snapshot':
      return { label: 'Snapshot Captured', icon: '📷', className: 'timeline-snapshot' };
  }
}

export function ReviewerSessionDetail({ sessionId }: { sessionId: string }) {
  const [reviewerKey, setReviewerKey] = useState<string>('');
  const [keyInput, setKeyInput] = useState<string>('');
  const [detail, setDetail] = useState<ReviewerDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scoreInput, setScoreInput] = useState<string>('');
  const [scoreSaving, setScoreSaving] = useState(false);
  const [scoreMessage, setScoreMessage] = useState<string | null>(null);

  const loadDetail = useCallback(
    async (key: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/reviewer/sessions/${encodeURIComponent(sessionId)}`, {
          headers: { 'x-reviewer-key': key },
        });
        if (res.status === 401) {
          try {
            window.sessionStorage.removeItem(REVIEWER_SESSION_STORAGE_KEY);
          } catch {
            // Ignore
          }
          setReviewerKey('');
          setError('Invalid reviewer key.');
          setLoading(false);
          return;
        }
        if (res.status === 404) {
          setError('Session not found.');
          setLoading(false);
          return;
        }
        if (!res.ok) {
          setError('Unable to load session details.');
          setLoading(false);
          return;
        }
        const data = (await res.json()) as ReviewerDetailPayload;
        setDetail(data);
        setReviewerKey(key);
        setScoreInput(data.session.score !== null ? String(data.session.score) : '');
        try {
          window.sessionStorage.setItem(REVIEWER_SESSION_STORAGE_KEY, key);
        } catch {
          // Ignore
        }
      } catch {
        setError('Network error while loading session details.');
      } finally {
        setLoading(false);
      }
    },
    [sessionId],
  );

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(REVIEWER_SESSION_STORAGE_KEY);
      if (saved && saved.trim().length > 0) {
        setKeyInput(saved);
        void loadDetail(saved);
      }
    } catch {
      // Ignore
    }
  }, [loadDetail]);

  async function handleSaveScore(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setScoreMessage(null);
    const parsedScore = Number(scoreInput);
    if (!Number.isInteger(parsedScore) || parsedScore < 0 || parsedScore > 100) {
      setScoreMessage('Score must be an integer between 0 and 100.');
      return;
    }

    setScoreSaving(true);
    try {
      const res = await fetch(
        `/api/reviewer/sessions/${encodeURIComponent(sessionId)}/score`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-reviewer-key': reviewerKey,
          },
          body: JSON.stringify({ score: parsedScore }),
        },
      );
      if (!res.ok) {
        setScoreMessage('Failed to save score.');
      } else {
        setScoreMessage('Score saved.');
        setDetail((prev) =>
          prev ? { ...prev, session: { ...prev.session, score: parsedScore } } : prev,
        );
      }
    } catch {
      setScoreMessage('Network error while saving score.');
    } finally {
      setScoreSaving(false);
    }
  }

  if (!reviewerKey && !detail) {
    return (
      <div className="container-narrow">
        <div className="card">
          <h1 className="card-title">Reviewer Authentication Required</h1>
          <p className="card-subtitle">Enter the reviewer key to inspect this session.</p>
          {error && (
            <div className="banner banner-error" role="alert">
              {error}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (keyInput.trim()) void loadDetail(keyInput.trim());
            }}
          >
            <div className="form-group">
              <label className="form-label" htmlFor="detail-reviewer-key">
                Reviewer Key
              </label>
              <input
                id="detail-reviewer-key"
                type="password"
                className="input"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
              {loading ? 'Loading...' : 'View Session'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (loading && !detail) {
    return (
      <div className="container">
        <div className="card">Loading candidate session...</div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="container-narrow">
        <div className="card">
          <h1 className="card-title">Error</h1>
          <p className="card-subtitle">{error ?? 'Session not available.'}</p>
          <Link href="/reviewer" className="btn btn-primary">
            Back to Reviewer Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { session, flags, events } = detail;

  return (
    <main className="container">
      <div style={{ marginBottom: '1rem' }}>
        <Link href="/reviewer">← Back to Reviewer Dashboard</Link>
      </div>

      {/* Candidate header */}
      <section className="card" style={{ marginBottom: '1.25rem' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h1 className="card-title">{session.name}</h1>
            <p className="card-subtitle" style={{ marginBottom: '0.5rem' }}>
              {session.email} · <span className="mono">{session.id}</span>
            </p>
            <div className="meta-row">
              <span>
                <strong>Started:</strong> {new Date(session.startedAt).toLocaleString()}
              </span>
              <span>
                <strong>Deadline:</strong> {new Date(session.deadlineAt).toLocaleString()}
              </span>
              {session.submittedAt && (
                <span>
                  <strong>Submitted:</strong> {new Date(session.submittedAt).toLocaleString()}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {session.status === 'submitted' && (
              <span className="badge badge-submitted">Submitted</span>
            )}
            {session.status === 'in_progress' && (
              <span className="badge badge-in-progress">In-Progress</span>
            )}
            {session.status === 'expired' && <span className="badge badge-expired">Expired</span>}
            {session.late && <span className="badge badge-warning">Late submission</span>}
          </div>
        </div>

        {/* Score editor */}
        <form
          onSubmit={handleSaveScore}
          style={{
            marginTop: '1rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          <label htmlFor="score-input" style={{ fontWeight: 600, fontSize: '0.9rem' }}>
            Reviewer Score (0–100):
          </label>
          <input
            id="score-input"
            type="number"
            min={0}
            max={100}
            className="input"
            style={{ width: '110px' }}
            value={scoreInput}
            onChange={(e) => setScoreInput(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary" disabled={scoreSaving}>
            {scoreSaving ? 'Saving...' : 'Save Score'}
          </button>
          {scoreMessage && (
            <span className="muted" style={{ fontSize: '0.88rem' }}>
              {scoreMessage}
            </span>
          )}
        </form>
      </section>

      {/* Integrity flags summary */}
      <section className="card" style={{ marginBottom: '1.25rem' }} data-testid="flags-panel">
        <h2 style={{ margin: '0 0 0.75rem 0', fontSize: '1.1rem' }}>Integrity Summary</h2>
        <div className="meta-row" style={{ marginBottom: '0.75rem' }}>
          <span>
            <strong>Tab switches:</strong> {flags.tabSwitches}
          </span>
          <span>
            <strong>Large pastes (&gt;100 chars):</strong> {flags.largePastes}
          </span>
          <span>
            <strong>Total flags:</strong> {flags.totalFlags}
          </span>
        </div>
        {flags.reasons.length === 0 ? (
          <span className="badge badge-submitted">No integrity flags triggered</span>
        ) : (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {flags.reasons.map((reason, idx) => (
              <span key={`${reason}-${idx}`} className="badge badge-danger">
                {reason}
              </span>
            ))}
          </div>
        )}
      </section>

      <div className="detail-grid">
        {/* Submitted Code */}
        <section className="card">
          <h2 style={{ margin: '0 0 0.75rem 0', fontSize: '1.1rem' }}>Submitted Code</h2>
          {session.code !== null ? (
            <SafeCodeBlock code={session.code} />
          ) : (
            <p className="muted">No code has been submitted for this session yet.</p>
          )}
        </section>

        {/* Chronological Integrity Timeline */}
        <section className="card" data-testid="integrity-timeline">
          <h2 style={{ margin: '0 0 0.75rem 0', fontSize: '1.1rem' }}>
            Chronological Integrity Timeline ({events.length})
          </h2>

          {events.length === 0 ? (
            <p className="muted" data-testid="empty-timeline">
              No integrity events recorded for this session.
            </p>
          ) : (
            <ul className="timeline-list">
              {events.map((evt, index) => {
                const style = eventStyle(evt);
                if (!evt.ok) {
                  return (
                    <li
                      key={`${evt.id}-${index}`}
                      className={`timeline-item ${style.className}`}
                      data-testid="unreadable-event-row"
                    >
                      <div style={{ fontWeight: 600 }}>
                        {style.icon} Unreadable event
                      </div>
                      <div className="muted" style={{ fontSize: '0.82rem', marginTop: '0.25rem' }}>
                        {evt.error} · Type: {evt.rawType} · Server:{' '}
                        {evt.serverTs ? new Date(evt.serverTs).toLocaleTimeString() : 'unknown'}
                      </div>
                    </li>
                  );
                }

                const pastePayload =
                  evt.type === 'clipboard_paste'
                    ? (evt.payload as ClipboardPastePayload)
                    : null;
                const snapshotPayload =
                  evt.type === 'snapshot' ? (evt.payload as SnapshotPayload) : null;

                return (
                  <li
                    key={`${evt.id}-${index}`}
                    className={`timeline-item ${style.className}`}
                    data-testid={`timeline-event-${evt.type}`}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        alignItems: 'center',
                      }}
                    >
                      <strong>
                        {style.icon} {style.label}
                      </strong>
                      <span className="mono muted" style={{ fontSize: '0.8rem' }}>
                        {formatRelativeTime(session.startedAt, evt.serverTs)}
                      </span>
                    </div>

                    <div className="muted" style={{ fontSize: '0.82rem', marginTop: '0.25rem' }}>
                      Server: {new Date(evt.serverTs).toLocaleTimeString()} · Client:{' '}
                      {new Date(evt.clientTs).toLocaleTimeString()}
                    </div>

                    {pastePayload && (
                      <div style={{ fontSize: '0.86rem', marginTop: '0.35rem' }}>
                        Pasted length: <strong>{pastePayload.length} chars</strong>
                        {pastePayload.blocked ? ' (clipboard read blocked)' : ''}
                      </div>
                    )}

                    {snapshotPayload && (
                      <div style={{ fontSize: '0.86rem', marginTop: '0.35rem' }}>
                        Mode: <strong>{snapshotPayload.mode}</strong>
                        {snapshotPayload.hash ? ` · Hash: ${snapshotPayload.hash}` : ''}
                        {snapshotPayload.thumbnailDataUrl &&
                          snapshotPayload.thumbnailDataUrl.startsWith('data:image/') && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={snapshotPayload.thumbnailDataUrl}
                              alt="Proctoring snapshot thumbnail"
                              className="snapshot-thumb"
                            />
                          )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
