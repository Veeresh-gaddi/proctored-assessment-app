import type { EventRecord, SessionRecord } from '@/core/types';
import type {
  CreateEventInput,
  CreateSessionInput,
  EventRepository,
  Repositories,
  SessionRepository,
  SubmitSessionInput,
  SubmitSessionResult,
} from './interfaces';

export class InMemorySessionRepository implements SessionRepository {
  private readonly byId = new Map<string, SessionRecord>();
  private readonly idByToken = new Map<string, string>();

  create(input: CreateSessionInput): SessionRecord {
    const record: SessionRecord = {
      id: input.id,
      token: input.token,
      name: input.name,
      email: input.email,
      consent: input.consent,
      consentAt: input.consentAt,
      status: 'in_progress',
      startedAt: input.startedAt,
      deadlineAt: input.deadlineAt,
      submittedAt: null,
      code: null,
      late: false,
      score: null,
      createdAt: input.createdAt,
    };
    this.byId.set(record.id, record);
    this.idByToken.set(record.token, record.id);
    return { ...record };
  }

  findById(id: string): SessionRecord | null {
    const found = this.byId.get(id);
    return found ? { ...found } : null;
  }

  findByToken(token: string): SessionRecord | null {
    const id = this.idByToken.get(token);
    if (!id) return null;
    return this.findById(id);
  }

  listAll(): SessionRecord[] {
    return Array.from(this.byId.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((s) => ({ ...s }));
  }

  submitIfInProgress(sessionId: string, input: SubmitSessionInput): SubmitSessionResult {
    const existing = this.byId.get(sessionId);
    if (!existing) {
      return { won: false, existing: null };
    }
    if (existing.status !== 'in_progress') {
      return { won: false, existing: { ...existing } };
    }
    const updated: SessionRecord = {
      ...existing,
      status: 'submitted',
      submittedAt: input.submittedAt,
      code: input.code,
      late: input.late,
    };
    this.byId.set(sessionId, updated);
    return { won: true, session: { ...updated } };
  }

  updateScore(sessionId: string, score: number): SessionRecord | null {
    const existing = this.byId.get(sessionId);
    if (!existing) return null;
    const updated: SessionRecord = { ...existing, score };
    this.byId.set(sessionId, updated);
    return { ...updated };
  }
}

export class InMemoryEventRepository implements EventRepository {
  private readonly eventsBySession = new Map<string, EventRecord[]>();

  insertMany(events: CreateEventInput[]): EventRecord[] {
    const inserted: EventRecord[] = [];
    for (const item of events) {
      const record: EventRecord = {
        id: item.id,
        sessionId: item.sessionId,
        type: item.type,
        clientTs: item.clientTs,
        serverTs: item.serverTs,
        payload: item.payload,
      };
      const list = this.eventsBySession.get(record.sessionId) ?? [];
      list.push(record);
      this.eventsBySession.set(record.sessionId, list);
      inserted.push({ ...record });
    }
    return inserted;
  }

  listBySessionId(sessionId: string): EventRecord[] {
    const list = this.eventsBySession.get(sessionId) ?? [];
    return [...list]
      .sort((a, b) => a.serverTs - b.serverTs || a.clientTs - b.clientTs)
      .map((e) => ({ ...e }));
  }

  listAll(): EventRecord[] {
    const all: EventRecord[] = [];
    for (const list of this.eventsBySession.values()) {
      for (const e of list) {
        all.push({ ...e });
      }
    }
    return all;
  }
}

export function createInMemoryRepositories(): Repositories {
  return {
    sessions: new InMemorySessionRepository(),
    events: new InMemoryEventRepository(),
    backend: 'memory',
  };
}
