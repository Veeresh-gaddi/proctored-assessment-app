'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { SessionStatus } from '@/core/types';

export const REVIEWER_SESSION_STORAGE_KEY = 'proctored_reviewer_key_v1';

interface ReviewerSessionRow {
  id: string;
  name: string;
  email: string;
  status: SessionStatus;
  score: number | null;
  flagCount: number;
  late: boolean;
  startedAt: number;
}

function statusBadge(status: SessionStatus) {
  if (status === 'submitted') {
    return <span className="badge badge-submitted">Submitted</span>;
  }
  if (status === 'expired') {
    return <span className="badge badge-expired">Expired</span>;
  }
  return <span className="badge badge-in-progress">In-Progress</span>;
}

export function ReviewerDashboard() {
  const router = useRouter();
  const [reviewerKey, setReviewerKey] = useState<string>('');
  const [keyInput, setKeyInput] = useState<string>('');
  const [sessions, setSessions] = useState<ReviewerSessionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);

  const fetchSessions = useCallback(async (key: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/reviewer/sessions', {
        headers: { 'x-reviewer-key': key },
      });
      if (response.status === 401) {
        try {
          window.sessionStorage.removeItem(REVIEWER_SESSION_STORAGE_KEY);
        } catch {
          // Ignore
        }
        setAuthenticated(false);
        setReviewerKey('');
        setError('Invalid reviewer key. Please try again.');
        setLoading(false);
        return;
      }
      if (!response.ok) {
        setError('Unable to load reviewer sessions.');
        setLoading(false);
        return;
      }
      const data = (await response.json()) as { sessions?: ReviewerSessionRow[] };
      setSessions(data.sessions ?? []);
      setAuthenticated(true);
      setReviewerKey(key);
      try {
        window.sessionStorage.setItem(REVIEWER_SESSION_STORAGE_KEY, key);
      } catch {
        // Ignore
      }
    } catch {
      setError('Network error while loading sessions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(REVIEWER_SESSION_STORAGE_KEY);
      if (saved && saved.trim().length > 0) {
        setKeyInput(saved);
        void fetchSessions(saved);
      }
    } catch {
      // Ignore
    }
  }, [fetchSessions]);

  useEffect(() => {
    if (!authenticated || !reviewerKey) return;
    const timer = window.setInterval(() => {
      void fetchSessions(reviewerKey);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [authenticated, reviewerKey, fetchSessions]);

  if (!authenticated) {
    return (
      <div className="container-narrow">
        <div className="card">
          <h1 className="card-title">Reviewer Access</h1>
          <p className="card-subtitle">
            Enter your reviewer key (`REVIEWER_KEY`) to inspect candidate sessions and integrity
            logs.
          </p>

          {error && (
            <div className="banner banner-error" role="alert">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!keyInput.trim()) {
                setError('Reviewer key is required.');
                return;
              }
              void fetchSessions(keyInput.trim());
            }}
          >
            <div className="form-group">
              <label className="form-label" htmlFor="reviewer-key-input">
                Reviewer Key
              </label>
              {/* Suppresses hydration warnings caused by browser extensions that inject attributes (for example fdprocessedid) into form controls. */}
              <input
                id="reviewer-key-input"
                type="password"
                suppressHydrationWarning
                className="input"
                placeholder="Enter reviewer key"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
              />
            </div>
            <button
              type="submit"
              suppressHydrationWarning
              className="btn btn-primary btn-full"
              disabled={loading}
            >
              {loading ? 'Verifying...' : 'Unlock Reviewer Dashboard'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <main className="container">
      <div className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
            marginBottom: '1rem',
          }}
        >
          <div>
            <h1 className="card-title">Reviewer Dashboard</h1>
            <p className="card-subtitle" style={{ marginBottom: 0 }}>
              Auto-refreshes every 10 seconds · Click any candidate row to inspect code &amp;
              telemetry.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void fetchSessions(reviewerKey)}
              disabled={loading}
            >
              {loading ? 'Refreshing...' : 'Refresh Now'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                try {
                  window.sessionStorage.removeItem(REVIEWER_SESSION_STORAGE_KEY);
                } catch {
                  // Ignore
                }
                setAuthenticated(false);
                setReviewerKey('');
                setKeyInput('');
                setSessions([]);
              }}
            >
              Lock
            </button>
          </div>
        </div>

        {error && (
          <div className="banner banner-error" role="alert">
            {error}
          </div>
        )}

        {sessions.length === 0 ? (
          <p className="muted" style={{ padding: '1.5rem 0' }}>
            No assessment sessions recorded yet.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="reviewer-sessions-table">
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Flags</th>
                  <th>Late</th>
                  <th>Started</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => router.push(`/reviewer/sessions/${row.id}`)}
                    data-testid={`session-row-${row.id}`}
                  >
                    <td>
                      <Link
                        href={`/reviewer/sessions/${row.id}`}
                        onClick={(e) => e.stopPropagation()}
                        style={{ fontWeight: 600 }}
                      >
                        {row.name}
                      </Link>
                    </td>
                    <td>{row.email}</td>
                    <td>{statusBadge(row.status)}</td>
                    <td>{row.score !== null ? `${row.score}/100` : '—'}</td>
                    <td>
                      {row.flagCount > 0 ? (
                        <span className="badge badge-danger">{row.flagCount}</span>
                      ) : (
                        <span className="badge badge-neutral">0</span>
                      )}
                    </td>
                    <td>
                      {row.late ? (
                        <span className="badge badge-warning">Late</span>
                      ) : (
                        <span className="muted">No</span>
                      )}
                    </td>
                    <td>{new Date(row.startedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
