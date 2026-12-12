'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH } from '@/core/config';
import { clearSessionCredentials, loadSessionCredentials, saveSessionCredentials } from './storage';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function OnboardingForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState<{ name: boolean; email: boolean; consent: boolean }>({
    name: false,
    email: false,
    consent: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [hasActiveSession, setHasActiveSession] = useState(false);

  useEffect(() => {
    const existing = loadSessionCredentials();
    if (!existing) return;
    let active = true;
    fetch('/api/sessions/state', {
      headers: { Authorization: `Bearer ${existing.token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { status?: string } | null) => {
        if (!active) return;
        if (data && data.status === 'in_progress') {
          setHasActiveSession(true);
        }
      })
      .catch(() => {
        // Ignore network errors while checking resume banner
      });
    return () => {
      active = false;
    };
  }, []);

  const errors = useMemo(() => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    let nameError: string | null = null;
    if (trimmedName.length === 0) {
      nameError = 'Full name is required.';
    } else if (trimmedName.length > MAX_NAME_LENGTH) {
      nameError = `Name must be at most ${MAX_NAME_LENGTH} characters.`;
    }

    let emailError: string | null = null;
    if (trimmedEmail.length === 0) {
      emailError = 'Email address is required.';
    } else if (trimmedEmail.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(trimmedEmail)) {
      emailError = 'Please enter a valid email address.';
    }

    const consentError = consent
      ? null
      : 'You must consent to webcam and screen monitoring to begin.';

    return {
      nameError,
      emailError,
      consentError,
      isValid: !nameError && !emailError && !consentError,
    };
  }, [name, email, consent]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched({ name: true, email: true, consent: true });
    setServerError(null);

    if (!errors.isValid || submitting) {
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          consent: true,
        }),
      });

      const data = (await response.json()) as {
        sessionId?: string;
        token?: string;
        startedAt?: number;
        deadlineAt?: number;
        serverNow?: number;
        error?: { message?: string };
      };

      if (!response.ok || !data.sessionId || !data.token || !data.startedAt || !data.deadlineAt) {
        setServerError(data.error?.message ?? 'Unable to start assessment. Please try again.');
        setSubmitting(false);
        return;
      }

      const serverNow = typeof data.serverNow === 'number' ? data.serverNow : Date.now();
      saveSessionCredentials({
        sessionId: data.sessionId,
        token: data.token,
        startedAt: data.startedAt,
        deadlineAt: data.deadlineAt,
        serverOffsetMs: serverNow - Date.now(),
      });

      router.push('/assessment');
    } catch {
      setServerError('Network error while starting assessment. Please check your connection.');
      setSubmitting(false);
    }
  }

  return (
    <div className="card">
      <h1 className="card-title">Technical Assessment Onboarding</h1>
      <p className="card-subtitle">
        Duration: 15 minutes · Single coding question · Integrity telemetry enabled once started.
      </p>

      {hasActiveSession && (
        <div className="banner banner-warning" role="status">
          <strong>Active session detected.</strong> You can resume your in-progress assessment or
          start a new session below.
          <div style={{ marginTop: '0.6rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => router.push('/assessment')}
            >
              Resume Active Assessment
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                clearSessionCredentials();
                setHasActiveSession(false);
              }}
            >
              Discard Local Token
            </button>
          </div>
        </div>
      )}

      {serverError && (
        <div className="banner banner-error" role="alert">
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        <div className="form-group">
          <label className="form-label" htmlFor="candidate-name">
            Full Name
          </label>
          {/* Suppresses hydration warnings caused by browser extensions that inject attributes (for example fdprocessedid) into form controls. */}
          <input
            id="candidate-name"
            name="name"
            type="text"
            autoComplete="name"
            suppressHydrationWarning
            className={`input ${touched.name && errors.nameError ? 'input-error' : ''}`}
            placeholder="Ada Lovelace"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
            aria-invalid={Boolean(touched.name && errors.nameError)}
          />
          {touched.name && errors.nameError && (
            <div className="field-error" role="alert">
              {errors.nameError}
            </div>
          )}
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="candidate-email">
            Email Address
          </label>
          <input
            id="candidate-email"
            name="email"
            type="email"
            autoComplete="email"
            suppressHydrationWarning
            className={`input ${touched.email && errors.emailError ? 'input-error' : ''}`}
            placeholder="ada@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
            aria-invalid={Boolean(touched.email && errors.emailError)}
          />
          {touched.email && errors.emailError && (
            <div className="field-error" role="alert">
              {errors.emailError}
            </div>
          )}
        </div>

        <div className="form-group">
          <label className="checkbox-row" htmlFor="candidate-consent">
            <input
              id="candidate-consent"
              name="consent"
              type="checkbox"
              suppressHydrationWarning
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                setTouched((prev) => ({ ...prev, consent: true }));
              }}
            />
            <span>I consent to webcam and screen monitoring during this assessment.</span>
          </label>
          {touched.consent && errors.consentError && (
            <div className="field-error" role="alert">
              {errors.consentError}
            </div>
          )}
        </div>

        <button
          type="submit"
          suppressHydrationWarning
          className="btn btn-primary btn-full"
          disabled={!errors.isValid || submitting}
        >
          {submitting ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Starting Assessment...
            </>
          ) : (
            'Start Assessment'
          )}
        </button>
      </form>
    </div>
  );
}
