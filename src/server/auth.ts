import crypto from 'node:crypto';
import type { SessionRecord } from '@/core/types';
import type { SessionRepository } from './repositories/interfaces';

/**
 * Compares two strings in constant time by hashing both to fixed 32-byte SHA-256 digests.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Generates a cryptographically random 32-byte hex token (64 hex chars).
 */
export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Extracts a Bearer token from an Authorization header, or returns null.
 */
export function extractBearerToken(headers: Headers): string | null {
  const auth = headers.get('authorization');
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match || !match[1]) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export type CandidateAuthResult =
  | { ok: true; session: SessionRecord; token: string }
  | { ok: false; status: 401 | 403; code: string; message: string };

/**
 * Verifies Bearer token and ensures optional targetSessionId matches the authenticated session.
 */
export function authenticateCandidate(
  headers: Headers,
  sessions: SessionRepository,
  targetSessionId?: string,
): CandidateAuthResult {
  const token = extractBearerToken(headers);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Missing or malformed Authorization Bearer token',
    };
  }

  const session = sessions.findByToken(token);
  if (!session || !constantTimeEqual(session.token, token)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      message: 'Invalid session token',
    };
  }

  const headerSessionId = headers.get('x-session-id')?.trim();
  const claimedSessionId = targetSessionId ?? headerSessionId;
  if (claimedSessionId && !constantTimeEqual(session.id, claimedSessionId)) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_SESSION',
      message: 'Token does not belong to the requested session',
    };
  }

  return { ok: true, session, token };
}

/**
 * Verifies the x-reviewer-key header against REVIEWER_KEY in constant time.
 */
export function authenticateReviewer(headers: Headers): boolean {
  const expectedKey = process.env.REVIEWER_KEY;
  if (!expectedKey || expectedKey.trim().length === 0) {
    return false;
  }
  const providedKey = headers.get('x-reviewer-key');
  if (!providedKey) {
    return false;
  }
  return constantTimeEqual(providedKey, expectedKey);
}
