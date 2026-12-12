import type Database from 'better-sqlite3';
import type { EventRecord, SessionRecord, SessionStatus } from '@/core/types';
import type {
  CreateEventInput,
  CreateSessionInput,
  EventRepository,
  Repositories,
  SessionRepository,
  SubmitSessionInput,
  SubmitSessionResult,
} from './interfaces';

interface SessionRow {
  id: string;
  token: string;
  name: string;
  email: string;
  consent: number;
  consent_at: number;
  status: string;
  started_at: number;
  deadline_at: number;
  submitted_at: number | null;
  code: string | null;
  late: number;
  score: number | null;
  created_at: number;
}

interface EventRow {
  id: string;
  session_id: string;
  type: string;
  client_ts: number;
  server_ts: number;
  payload: string;
}

function mapSessionRow(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    token: row.token,
    name: row.name,
    email: row.email,
    consent: row.consent === 1,
    consentAt: row.consent_at,
    status: row.status as SessionStatus,
    startedAt: row.started_at,
    deadlineAt: row.deadline_at,
    submittedAt: row.submitted_at,
    code: row.code,
    late: row.late === 1,
    score: row.score,
    createdAt: row.created_at,
  };
}

function mapEventRow(row: EventRow): EventRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    type: row.type,
    clientTs: row.client_ts,
    serverTs: row.server_ts,
    payload: row.payload,
  };
}

export function initializeSqliteSchema(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      consent INTEGER NOT NULL,
      consent_at INTEGER NOT NULL,
      status TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      deadline_at INTEGER NOT NULL,
      submitted_at INTEGER,
      code TEXT,
      late INTEGER NOT NULL DEFAULT 0,
      score INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);
    CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON sessions(created_at DESC);

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      type TEXT NOT NULL,
      client_ts INTEGER NOT NULL,
      server_ts INTEGER NOT NULL,
      payload TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_events_session_ts ON events(session_id, server_ts, client_ts);
  `);
}

export class SqliteSessionRepository implements SessionRepository {
  constructor(private readonly db: Database.Database) {}

  create(input: CreateSessionInput): SessionRecord {
    const stmt = this.db.prepare(`
      INSERT INTO sessions (
        id, token, name, email, consent, consent_at, status,
        started_at, deadline_at, submitted_at, code, late, score, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, NULL, NULL, 0, NULL, ?)
    `);
    stmt.run(
      input.id,
      input.token,
      input.name,
      input.email,
      input.consent ? 1 : 0,
      input.consentAt,
      input.startedAt,
      input.deadlineAt,
      input.createdAt,
    );
    const created = this.findById(input.id);
    if (!created) {
      throw new Error('Failed to retrieve created session');
    }
    return created;
  }

  findById(id: string): SessionRecord | null {
    const row = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
      | SessionRow
      | undefined;
    return row ? mapSessionRow(row) : null;
  }

  findByToken(token: string): SessionRecord | null {
    const row = this.db.prepare('SELECT * FROM sessions WHERE token = ?').get(token) as
      | SessionRow
      | undefined;
    return row ? mapSessionRow(row) : null;
  }

  listAll(): SessionRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM sessions ORDER BY created_at DESC')
      .all() as SessionRow[];
    return rows.map(mapSessionRow);
  }

  submitIfInProgress(sessionId: string, input: SubmitSessionInput): SubmitSessionResult {
    const stmt = this.db.prepare(`
      UPDATE sessions
      SET status = 'submitted',
          submitted_at = ?,
          code = ?,
          late = ?
      WHERE id = ? AND status = 'in_progress'
    `);
    const info = stmt.run(input.submittedAt, input.code, input.late ? 1 : 0, sessionId);
    if (info.changes === 1) {
      const updated = this.findById(sessionId);
      if (!updated) {
        throw new Error('Submitted session could not be loaded');
      }
      return { won: true, session: updated };
    }
    return { won: false, existing: this.findById(sessionId) };
  }

  updateScore(sessionId: string, score: number): SessionRecord | null {
    const info = this.db
      .prepare('UPDATE sessions SET score = ? WHERE id = ?')
      .run(score, sessionId);
    if (info.changes === 0) return null;
    return this.findById(sessionId);
  }
}

export class SqliteEventRepository implements EventRepository {
  constructor(private readonly db: Database.Database) {}

  insertMany(events: CreateEventInput[]): EventRecord[] {
    const stmt = this.db.prepare(`
      INSERT INTO events (id, session_id, type, client_ts, server_ts, payload)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertTx = this.db.transaction((rows: CreateEventInput[]) => {
      for (const row of rows) {
        stmt.run(row.id, row.sessionId, row.type, row.clientTs, row.serverTs, row.payload);
      }
    });
    insertTx(events);
    return events.map((e) => ({ ...e }));
  }

  listBySessionId(sessionId: string): EventRecord[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM events WHERE session_id = ? ORDER BY server_ts ASC, client_ts ASC',
      )
      .all(sessionId) as EventRow[];
    return rows.map(mapEventRow);
  }

  listAll(): EventRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM events ORDER BY server_ts ASC, client_ts ASC')
      .all() as EventRow[];
    return rows.map(mapEventRow);
  }
}

export function createSqliteRepositories(db: Database.Database): Repositories {
  initializeSqliteSchema(db);
  return {
    sessions: new SqliteSessionRepository(db),
    events: new SqliteEventRepository(db),
    backend: 'sqlite',
  };
}
