import type { EventRecord, EventType, SessionRecord } from '@/core/types';

export interface CreateSessionInput {
  id: string;
  token: string;
  name: string;
  email: string;
  consent: boolean;
  consentAt: number;
  startedAt: number;
  deadlineAt: number;
  createdAt: number;
}

export interface SubmitSessionInput {
  submittedAt: number;
  code: string;
  late: boolean;
}

export type SubmitSessionResult =
  | { won: true; session: SessionRecord }
  | { won: false; existing: SessionRecord | null };

export interface CreateEventInput {
  id: string;
  sessionId: string;
  type: EventType;
  clientTs: number;
  serverTs: number;
  payload: string;
}

export interface SessionRepository {
  create(input: CreateSessionInput): SessionRecord;
  findById(id: string): SessionRecord | null;
  findByToken(token: string): SessionRecord | null;
  listAll(): SessionRecord[];
  submitIfInProgress(sessionId: string, input: SubmitSessionInput): SubmitSessionResult;
  updateScore(sessionId: string, score: number): SessionRecord | null;
}

export interface EventRepository {
  insertMany(events: CreateEventInput[]): EventRecord[];
  listBySessionId(sessionId: string): EventRecord[];
  listAll(): EventRecord[];
}

export interface Repositories {
  sessions: SessionRepository;
  events: EventRepository;
  backend: 'sqlite' | 'memory';
}
