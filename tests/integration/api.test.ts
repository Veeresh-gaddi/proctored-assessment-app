import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSESSMENT_DURATION_MS, SUBMIT_GRACE_MS } from '@/core/config';
import { GET as reviewerDetailGet } from '@/app/api/reviewer/sessions/[id]/route';
import { PATCH as reviewerScorePatch } from '@/app/api/reviewer/sessions/[id]/score/route';
import { GET as reviewerListGet } from '@/app/api/reviewer/sessions/route';
import { POST as eventsPost } from '@/app/api/sessions/events/route';
import { POST as startPost } from '@/app/api/sessions/start/route';
import { GET as stateGet } from '@/app/api/sessions/state/route';
import { POST as submitPost } from '@/app/api/sessions/submit/route';
import { getEventRateLimiter } from '@/server/rateLimit';
import { setRepositoriesForTesting } from '@/server/repositories';
import type { Repositories } from '@/server/repositories/interfaces';
import { createInMemoryRepositories } from '@/server/repositories/memory';
import { createSqliteRepositories } from '@/server/repositories/sqlite';

const REVIEWER_KEY = 'test-reviewer-secret-key';

function jsonRequest(
  url: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('API integration tests (InMemory repository)', () => {
  let repos: Repositories;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T10:00:00.000Z'));
    process.env.REVIEWER_KEY = REVIEWER_KEY;
    repos = createInMemoryRepositories();
    setRepositoriesForTesting(repos);
    getEventRateLimiter().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    setRepositoriesForTesting(undefined);
    getEventRateLimiter().reset();
  });

  it('rejects empty name, invalid email, and missing consent with 400 and creates no session', async () => {
    const res1 = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: '   ',
        email: 'ada@example.com',
        consent: true,
      }),
    );
    expect(res1.status).toBe(400);

    const res2 = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: 'Ada Lovelace',
        email: 'not-an-email',
        consent: true,
      }),
    );
    expect(res2.status).toBe(400);

    const res3 = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        consent: false,
      }),
    );
    expect(res3.status).toBe(400);

    const listRes = await reviewerListGet(
      new Request('http://localhost/api/reviewer/sessions', {
        headers: { 'x-reviewer-key': REVIEWER_KEY },
      }),
    );
    const listData = await listRes.json();
    expect(listData.sessions).toEqual([]);
  });

  it('runs full session lifecycle: start -> resume -> events -> submit -> 409 idempotent -> reviewer inspection', async () => {
    const startRes = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: 'Grace Hopper',
        email: 'grace@example.com',
        consent: true,
      }),
    );
    expect(startRes.status).toBe(201);
    const started = await startRes.json();
    expect(started.sessionId).toBeTruthy();
    expect(started.token).toHaveLength(64);

    // Refresh recovery via /start with Bearer token returns the same session
    const resumeRes = await startPost(
      jsonRequest(
        'http://localhost/api/sessions/start',
        'POST',
        {},
        { authorization: `Bearer ${started.token}` },
      ),
    );
    expect(resumeRes.status).toBe(200);
    const resumed = await resumeRes.json();
    expect(resumed.sessionId).toBe(started.sessionId);
    expect(resumed.resumed).toBe(true);

    // Check /state endpoint
    const stateRes = await stateGet(
      new Request('http://localhost/api/sessions/state', {
        headers: { authorization: `Bearer ${started.token}` },
      }),
    );
    expect(stateRes.status).toBe(200);
    const stateData = await stateRes.json();
    expect(stateData.status).toBe('in_progress');

    // Post mixed batch: 6 valid events (4 blurs + 1 large paste + 1 snapshot) + 1 malformed event
    const eventsRes = await eventsPost(
      jsonRequest(
        'http://localhost/api/sessions/events',
        'POST',
        {
          events: [
            { type: 'integrity_blur', clientTs: Date.now() + 100, payload: { source: 'window' } },
            { type: 'integrity_focus', clientTs: Date.now() + 200, payload: { source: 'window' } },
            { type: 'integrity_blur', clientTs: Date.now() + 300, payload: {} },
            { type: 'integrity_blur', clientTs: Date.now() + 400, payload: {} },
            { type: 'integrity_blur', clientTs: Date.now() + 500, payload: {} },
            { type: 'clipboard_paste', clientTs: Date.now() + 600, payload: { length: 150 } },
            {
              type: 'snapshot',
              clientTs: Date.now() + 700,
              payload: { mode: 'canvas', hash: 'h1' },
            },
            { type: 'unknown_event', clientTs: Date.now() + 800, payload: {} },
          ],
        },
        { authorization: `Bearer ${started.token}` },
      ),
    );
    expect(eventsRes.status).toBe(200);
    const eventsData = await eventsRes.json();
    expect(eventsData.acceptedCount).toBe(7);
    expect(eventsData.rejected).toHaveLength(1);
    expect(eventsData.rejected[0].index).toBe(7);

    // Concurrent submit race: exactly one wins, one gets 409
    const [sub1, sub2] = await Promise.all([
      submitPost(
        jsonRequest(
          'http://localhost/api/sessions/submit',
          'POST',
          { code: 'function firstNonRepeatingChar(s) { return s[0] ?? null; }' },
          { authorization: `Bearer ${started.token}` },
        ),
      ),
      submitPost(
        jsonRequest(
          'http://localhost/api/sessions/submit',
          'POST',
          { code: 'overwritten-code' },
          { authorization: `Bearer ${started.token}` },
        ),
      ),
    ]);
    const statuses = [sub1.status, sub2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Subsequent submit also returns 409 with submittedAt and preserves first submission
    const sub3 = await submitPost(
      jsonRequest(
        'http://localhost/api/sessions/submit',
        'POST',
        { code: 'third-attempt' },
        { authorization: `Bearer ${started.token}` },
      ),
    );
    expect(sub3.status).toBe(409);
    const sub3Data = await sub3.json();
    expect(sub3Data.submittedAt).toBeTypeOf('number');

    // Events rejected after submit (409)
    const afterSubmitEvents = await eventsPost(
      jsonRequest(
        'http://localhost/api/sessions/events',
        'POST',
        { events: [{ type: 'integrity_blur', clientTs: Date.now(), payload: {} }] },
        { authorization: `Bearer ${started.token}` },
      ),
    );
    expect(afterSubmitEvents.status).toBe(409);

    // Reviewer list requires x-reviewer-key
    const unauthList = await reviewerListGet(new Request('http://localhost/api/reviewer/sessions'));
    expect(unauthList.status).toBe(401);

    const authList = await reviewerListGet(
      new Request('http://localhost/api/reviewer/sessions', {
        headers: { 'x-reviewer-key': REVIEWER_KEY },
      }),
    );
    expect(authList.status).toBe(200);
    const listJson = await authList.json();
    expect(listJson.sessions).toHaveLength(1);
    expect(listJson.sessions[0].flagCount).toBe(2);
    expect(listJson.sessions[0].token).toBeUndefined();

    // Reviewer detail shows code, flags, and events
    const detailRes = await reviewerDetailGet(
      new Request(`http://localhost/api/reviewer/sessions/${started.sessionId}`, {
        headers: { 'x-reviewer-key': REVIEWER_KEY },
      }),
      { params: Promise.resolve({ id: started.sessionId }) },
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.session.code).toContain('firstNonRepeatingChar');
    expect(detail.session.token).toBeUndefined();
    expect(detail.flags.flagged).toBe(true);
    expect(detail.flags.tabSwitches).toBe(4);
    expect(detail.flags.largePastes).toBe(1);
    expect(detail.events).toHaveLength(7);

    // Score update
    const scoreRes = await reviewerScorePatch(
      jsonRequest(
        `http://localhost/api/reviewer/sessions/${started.sessionId}/score`,
        'PATCH',
        { score: 92 },
        { 'x-reviewer-key': REVIEWER_KEY },
      ),
      { params: Promise.resolve({ id: started.sessionId }) },
    );
    expect(scoreRes.status).toBe(200);
    const scoreJson = await scoreRes.json();
    expect(scoreJson.score).toBe(92);

    // 404 for unknown session id
    const missingRes = await reviewerDetailGet(
      new Request('http://localhost/api/reviewer/sessions/non-existent-id', {
        headers: { 'x-reviewer-key': REVIEWER_KEY },
      }),
      { params: Promise.resolve({ id: 'non-existent-id' }) },
    );
    expect(missingRes.status).toBe(404);
  });

  it('prevents token of session A from writing events or submitting session B (403)', async () => {
    const resA = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: 'Candidate A',
        email: 'a@example.com',
        consent: true,
      }),
    );
    const resB = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: 'Candidate B',
        email: 'b@example.com',
        consent: true,
      }),
    );
    const sessionA = await resA.json();
    const sessionB = await resB.json();

    const crossEvents = await eventsPost(
      jsonRequest(
        'http://localhost/api/sessions/events',
        'POST',
        {
          sessionId: sessionB.sessionId,
          events: [{ type: 'integrity_blur', clientTs: Date.now(), payload: {} }],
        },
        { authorization: `Bearer ${sessionA.token}` },
      ),
    );
    expect(crossEvents.status).toBe(403);

    const crossSubmit = await submitPost(
      jsonRequest(
        'http://localhost/api/sessions/submit',
        'POST',
        { sessionId: sessionB.sessionId, code: 'malicious' },
        { authorization: `Bearer ${sessionA.token}` },
      ),
    );
    expect(crossSubmit.status).toBe(403);
  });

  it('marks late submissions beyond deadline + grace as late and flagged, and rejects events after expiry', async () => {
    const startRes = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: 'Late Candidate',
        email: 'late@example.com',
        consent: true,
      }),
    );
    const started = await startRes.json();

    // Advance clock past deadline + grace
    vi.advanceTimersByTime(ASSESSMENT_DURATION_MS + SUBMIT_GRACE_MS + 5_000);

    // Events should be rejected with 403 SESSION_EXPIRED
    const expiredEventsRes = await eventsPost(
      jsonRequest(
        'http://localhost/api/sessions/events',
        'POST',
        { events: [{ type: 'integrity_blur', clientTs: Date.now(), payload: {} }] },
        { authorization: `Bearer ${started.token}` },
      ),
    );
    expect(expiredEventsRes.status).toBe(403);

    // Submission still accepted but marked late = true and flagged
    const lateSubmitRes = await submitPost(
      jsonRequest(
        'http://localhost/api/sessions/submit',
        'POST',
        { code: 'function solve() { return null; }' },
        { authorization: `Bearer ${started.token}` },
      ),
    );
    expect(lateSubmitRes.status).toBe(200);
    const lateSubmitData = await lateSubmitRes.json();
    expect(lateSubmitData.late).toBe(true);

    const detailRes = await reviewerDetailGet(
      new Request(`http://localhost/api/reviewer/sessions/${started.sessionId}`, {
        headers: { 'x-reviewer-key': REVIEWER_KEY },
      }),
      { params: Promise.resolve({ id: started.sessionId }) },
    );
    const detail = await detailRes.json();
    expect(detail.session.late).toBe(true);
    expect(detail.flags.flagged).toBe(true);
    expect(detail.flags.reasons).toContain('Late submission (beyond grace period)');
  });

  it('supports atomic submit and corrupt event fallback in SQLite repository', async () => {
    const db = new Database(':memory:');
    const sqliteRepos = createSqliteRepositories(db);
    setRepositoriesForTesting(sqliteRepos);

    const startRes = await startPost(
      jsonRequest('http://localhost/api/sessions/start', 'POST', {
        name: 'SQLite Candidate',
        email: 'sqlite@example.com',
        consent: true,
      }),
    );
    const started = await startRes.json();

    // Insert a corrupt event directly into SQLite to verify resilient reviewer parsing
    db.prepare(
      'INSERT INTO events (id, session_id, type, client_ts, server_ts, payload) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('corrupt-1', started.sessionId, 'clipboard_paste', Date.now(), Date.now(), '{bad-json');

    const [s1, s2] = await Promise.all([
      submitPost(
        jsonRequest(
          'http://localhost/api/sessions/submit',
          'POST',
          { code: 'const a = 1;' },
          { authorization: `Bearer ${started.token}` },
        ),
      ),
      submitPost(
        jsonRequest(
          'http://localhost/api/sessions/submit',
          'POST',
          { code: 'const b = 2;' },
          { authorization: `Bearer ${started.token}` },
        ),
      ),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([200, 409]);

    const detailRes = await reviewerDetailGet(
      new Request(`http://localhost/api/reviewer/sessions/${started.sessionId}`, {
        headers: { 'x-reviewer-key': REVIEWER_KEY },
      }),
      { params: Promise.resolve({ id: started.sessionId }) },
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.events).toHaveLength(1);
    expect(detail.events[0].ok).toBe(false);
    db.close();
  });
});
