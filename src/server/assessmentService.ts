import crypto from 'node:crypto';
import { z } from 'zod';
import {
  ASSESSMENT_DURATION_MS,
  ASSESSMENT_QUESTION,
  MAX_CODE_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_NAME_LENGTH,
  MAX_EVENT_BATCH,
  SUBMIT_GRACE_MS,
} from '@/core/config';
import { normalizeEvent, safeParseEvent } from '@/core/events';
import { aggregateFlags } from '@/core/flags';
import { computeDeadline, isLate, resolveStatus } from '@/core/timer';
import type { FlagSummary, SafeParsedEvent, SessionRecord, SessionStatus } from '@/core/types';
import {
  authenticateCandidate,
  extractBearerToken,
  generateSessionToken,
} from './auth';
import type { Repositories } from './repositories/interfaces';
import type { SlidingWindowRateLimiter } from './rateLimit';

export const StartSessionSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(MAX_NAME_LENGTH, `Name must be at most ${MAX_NAME_LENGTH} characters`),
  email: z
    .string()
    .trim()
    .max(MAX_EMAIL_LENGTH, `Email must be at most ${MAX_EMAIL_LENGTH} characters`)
    .email('Please enter a valid email address'),
  consent: z.literal(true, {
    errorMap: () => ({ message: 'Consent is required to start the assessment' }),
  }),
});

export const SubmitSessionSchema = z.object({
  code: z
    .string()
    .max(MAX_CODE_LENGTH, `Code exceeds maximum length of ${MAX_CODE_LENGTH} characters`),
  sessionId: z.string().uuid().optional(),
});

export const EventsBatchBodySchema = z.object({
  events: z.array(z.unknown()).max(MAX_EVENT_BATCH, `Maximum ${MAX_EVENT_BATCH} events per batch`),
  sessionId: z.string().uuid().optional(),
});

export const UpdateScoreSchema = z.object({
  score: z.number().int().min(0).max(100),
});

export type ServiceResult<T> =
  | { ok: true; status: number; data: T }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      extra?: Record<string, unknown>;
      headers?: Record<string, string>;
    };

export interface StartSessionResponse {
  sessionId: string;
  token: string;
  startedAt: number;
  deadlineAt: number;
  serverNow: number;
  question: typeof ASSESSMENT_QUESTION;
  resumed: boolean;
}

export interface SessionStateResponse {
  sessionId: string;
  name: string;
  email: string;
  status: SessionStatus;
  startedAt: number;
  deadlineAt: number;
  serverNow: number;
  submittedAt: number | null;
  late: boolean;
  code: string | null;
  question: typeof ASSESSMENT_QUESTION;
}

export interface EventsBatchResponse {
  acceptedCount: number;
  rejected: Array<{ index: number; reason: string }>;
}

export interface SubmitSessionResponse {
  sessionId: string;
  status: 'submitted';
  submittedAt: number;
  late: boolean;
}

export interface ReviewerSessionSummary {
  id: string;
  name: string;
  email: string;
  status: SessionStatus;
  score: number | null;
  flagCount: number;
  late: boolean;
  startedAt: number;
  deadlineAt: number;
  submittedAt: number | null;
}

export interface ReviewerSessionDetail {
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
    createdAt: number;
  };
  flags: FlagSummary;
  events: SafeParsedEvent[];
}

export class AssessmentService {
  constructor(
    private readonly repos: Repositories,
    private readonly rateLimiter: SlidingWindowRateLimiter,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  startSession(headers: Headers, body: unknown): ServiceResult<StartSessionResponse> {
    const now = this.nowFn();
    const bearerToken = extractBearerToken(headers);

    if (bearerToken) {
      const existing = this.repos.sessions.findByToken(bearerToken);
      if (existing && resolveStatus(existing, now, SUBMIT_GRACE_MS) === 'in_progress') {
        return {
          ok: true,
          status: 200,
          data: {
            sessionId: existing.id,
            token: existing.token,
            startedAt: existing.startedAt,
            deadlineAt: existing.deadlineAt,
            serverNow: now,
            question: ASSESSMENT_QUESTION,
            resumed: true,
          },
        };
      }
    }

    const parsed = StartSessionSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        message: issue?.message ?? 'Invalid onboarding details',
      };
    }

    const startedAt = now;
    const deadlineAt = computeDeadline(startedAt, ASSESSMENT_DURATION_MS);
    const created = this.repos.sessions.create({
      id: crypto.randomUUID(),
      token: generateSessionToken(),
      name: parsed.data.name,
      email: parsed.data.email.toLowerCase(),
      consent: true,
      consentAt: now,
      startedAt,
      deadlineAt,
      createdAt: now,
    });

    return {
      ok: true,
      status: 201,
      data: {
        sessionId: created.id,
        token: created.token,
        startedAt: created.startedAt,
        deadlineAt: created.deadlineAt,
        serverNow: now,
        question: ASSESSMENT_QUESTION,
        resumed: false,
      },
    };
  }

  getSessionState(
    headers: Headers,
    targetSessionId?: string,
  ): ServiceResult<SessionStateResponse> {
    const auth = authenticateCandidate(headers, this.repos.sessions, targetSessionId);
    if (!auth.ok) {
      return { ok: false, status: auth.status, code: auth.code, message: auth.message };
    }

    const now = this.nowFn();
    const status = resolveStatus(auth.session, now, SUBMIT_GRACE_MS);

    return {
      ok: true,
      status: 200,
      data: {
        sessionId: auth.session.id,
        name: auth.session.name,
        email: auth.session.email,
        status,
        startedAt: auth.session.startedAt,
        deadlineAt: auth.session.deadlineAt,
        serverNow: now,
        submittedAt: auth.session.submittedAt,
        late: auth.session.late,
        code: auth.session.code,
        question: ASSESSMENT_QUESTION,
      },
    };
  }

  ingestEvents(headers: Headers, body: unknown): ServiceResult<EventsBatchResponse> {
    const parsedBody = EventsBatchBodySchema.safeParse(body);
    if (!parsedBody.success) {
      const issue = parsedBody.error.issues[0];
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        message: issue?.message ?? 'Invalid event batch payload',
      };
    }

    const auth = authenticateCandidate(
      headers,
      this.repos.sessions,
      parsedBody.data.sessionId,
    );
    if (!auth.ok) {
      return { ok: false, status: auth.status, code: auth.code, message: auth.message };
    }

    const now = this.nowFn();
    const effectiveStatus = resolveStatus(auth.session, now, SUBMIT_GRACE_MS);
    if (effectiveStatus === 'submitted') {
      return {
        ok: false,
        status: 409,
        code: 'SESSION_ALREADY_SUBMITTED',
        message: 'Cannot record events after session submission',
      };
    }
    if (effectiveStatus === 'expired') {
      return {
        ok: false,
        status: 403,
        code: 'SESSION_EXPIRED',
        message: 'Cannot record events for an expired session',
      };
    }

    const rateDecision = this.rateLimiter.check(auth.session.id, now);
    if (!rateDecision.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        message: 'Too many event batches submitted. Please retry shortly.',
        headers: {
          'Retry-After': String(Math.ceil(rateDecision.retryAfterMs / 1000)),
        },
      };
    }

    const accepted: Array<{
      id: string;
      sessionId: string;
      type: 'integrity_blur' | 'integrity_focus' | 'clipboard_paste' | 'snapshot';
      clientTs: number;
      serverTs: number;
      payload: string;
    }> = [];
    const rejected: Array<{ index: number; reason: string }> = [];

    parsedBody.data.events.forEach((rawEvent, index) => {
      const normalized = normalizeEvent(rawEvent);
      if (!normalized.ok) {
        rejected.push({ index, reason: normalized.reason });
        return;
      }
      accepted.push({
        id: crypto.randomUUID(),
        sessionId: auth.session.id,
        type: normalized.event.type,
        clientTs: normalized.event.clientTs,
        serverTs: now,
        payload: JSON.stringify(normalized.event.payload),
      });
    });

    if (accepted.length > 0) {
      this.repos.events.insertMany(accepted);
    }

    return {
      ok: true,
      status: 200,
      data: {
        acceptedCount: accepted.length,
        rejected,
      },
    };
  }

  submitSession(headers: Headers, body: unknown): ServiceResult<SubmitSessionResponse> {
    const parsedBody = SubmitSessionSchema.safeParse(body);
    if (!parsedBody.success) {
      const issue = parsedBody.error.issues[0];
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        message: issue?.message ?? 'Invalid submission payload',
      };
    }

    const auth = authenticateCandidate(
      headers,
      this.repos.sessions,
      parsedBody.data.sessionId,
    );
    if (!auth.ok) {
      return { ok: false, status: auth.status, code: auth.code, message: auth.message };
    }

    const now = this.nowFn();
    const late = isLate(auth.session.deadlineAt, now, SUBMIT_GRACE_MS);

    const result = this.repos.sessions.submitIfInProgress(auth.session.id, {
      submittedAt: now,
      code: parsedBody.data.code,
      late,
    });

    if (!result.won) {
      const existing = result.existing;
      if (existing && existing.status === 'submitted') {
        return {
          ok: false,
          status: 409,
          code: 'ALREADY_SUBMITTED',
          message: 'Assessment has already been submitted',
          extra: { submittedAt: existing.submittedAt },
        };
      }
      return {
        ok: false,
        status: 409,
        code: 'SESSION_NOT_ACTIVE',
        message: 'Session cannot be submitted in its current state',
      };
    }

    return {
      ok: true,
      status: 200,
      data: {
        sessionId: result.session.id,
        status: 'submitted',
        submittedAt: result.session.submittedAt ?? now,
        late: result.session.late,
      },
    };
  }

  listReviewerSessions(): ReviewerSessionSummary[] {
    const now = this.nowFn();
    const sessions = this.repos.sessions.listAll();
    const allEvents = this.repos.events.listAll();
    const eventsBySession = new Map<string, typeof allEvents>();

    for (const evt of allEvents) {
      const list = eventsBySession.get(evt.sessionId) ?? [];
      list.push(evt);
      eventsBySession.set(evt.sessionId, list);
    }

    return sessions.map((session) => this.toReviewerSummary(session, eventsBySession.get(session.id) ?? [], now));
  }

  private toReviewerSummary(
    session: SessionRecord,
    events: ReturnType<Repositories['events']['listBySessionId']>,
    now: number,
  ): ReviewerSessionSummary {
    const flags = aggregateFlags(events, { late: session.late });
    return {
      id: session.id,
      name: session.name,
      email: session.email,
      status: resolveStatus(session, now, SUBMIT_GRACE_MS),
      score: session.score,
      flagCount: flags.totalFlags,
      late: session.late,
      startedAt: session.startedAt,
      deadlineAt: session.deadlineAt,
      submittedAt: session.submittedAt,
    };
  }

  getReviewerSessionDetail(sessionId: string): ServiceResult<ReviewerSessionDetail> {
    const session = this.repos.sessions.findById(sessionId);
    if (!session) {
      return {
        ok: false,
        status: 404,
        code: 'NOT_FOUND',
        message: 'Session not found',
      };
    }

    const now = this.nowFn();
    const rawEvents = this.repos.events.listBySessionId(sessionId);
    const parsedEvents = rawEvents.map((evt) =>
      safeParseEvent({
        id: evt.id,
        type: evt.type,
        clientTs: evt.clientTs,
        serverTs: evt.serverTs,
        payload: evt.payload,
      }),
    );
    const flags = aggregateFlags(parsedEvents, { late: session.late });

    return {
      ok: true,
      status: 200,
      data: {
        session: {
          id: session.id,
          name: session.name,
          email: session.email,
          consent: session.consent,
          consentAt: session.consentAt,
          status: resolveStatus(session, now, SUBMIT_GRACE_MS),
          startedAt: session.startedAt,
          deadlineAt: session.deadlineAt,
          submittedAt: session.submittedAt,
          code: session.code,
          late: session.late,
          score: session.score,
          createdAt: session.createdAt,
        },
        flags,
        events: parsedEvents,
      },
    };
  }

  updateReviewerScore(
    sessionId: string,
    body: unknown,
  ): ServiceResult<{ sessionId: string; score: number }> {
    const parsed = UpdateScoreSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        message: issue?.message ?? 'Score must be an integer between 0 and 100',
      };
    }

    const updated = this.repos.sessions.updateScore(sessionId, parsed.data.score);
    if (!updated) {
      return {
        ok: false,
        status: 404,
        code: 'NOT_FOUND',
        message: 'Session not found',
      };
    }

    return {
      ok: true,
      status: 200,
      data: {
        sessionId: updated.id,
        score: parsed.data.score,
      },
    };
  }
}
