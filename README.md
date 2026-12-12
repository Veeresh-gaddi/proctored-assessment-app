# Proctored Technical Assessment Web App

A timed, single-question technical assessment platform built with **Next.js (App Router)**, **TypeScript (strict mode)**, **Zod**, and **SQLite (`better-sqlite3`)** with an automatic in-memory fallback. Candidates complete an authenticated 15-minute coding exercise while client-side telemetry records tab switches, clipboard pastes, and periodic synthetic canvas snapshots; reviewers inspect submissions, computed integrity flags, and chronological event timelines behind a reviewer-key-protected dashboard.

See the [Visual Walkthrough](docs/WALKTHROUGH.md) for screenshots of every step, and the [Test Matrix](docs/TEST_MATRIX.md), [Use Case Traceability](docs/UC_TRACEABILITY.md), [Bug Log](docs/BUG_LOG.md), and [AI Conversation Log](docs/AI_CONVERSATION_LOG.md) in `docs/`.

---

## Architecture Overview

The codebase enforces strict one-way layering (`app` / `api` → `server` → `core`):

```mermaid
flowchart LR
  UI["Candidate & Reviewer UI<br/>(src/app, src/components)"] -->|JSON + Bearer / x-reviewer-key| API["Thin API Route Handlers<br/>(src/app/api)"]
  API -->|Zod validation & HTTP mapping| Svc["Server Services & Auth<br/>(src/server)"]
  Svc -->|Pure rules & thresholds| Core["Pure Domain Logic<br/>(src/core — zero I/O)"]
  Svc --> Repo["Repository Interfaces<br/>(SessionRepository, EventRepository)"]
  Repo --> SQLite["SQLite (better-sqlite3)"]
  Repo --> Mem["InMemory Singleton Fallback<br/>(globalThis / tests)"]
```

### Folder Structure

```text
├── src/
│   ├── core/                  # Pure business logic (zero I/O): config, timer, flags, events, types
│   ├── server/
│   │   ├── repositories/      # Interfaces, SQLite & InMemory implementations, globalThis factory
│   │   ├── auth.ts            # Constant-time token & REVIEWER_KEY checks
│   │   ├── rateLimit.ts       # Per-session sliding window rate limiter for /events
│   │   ├── http.ts            # Standardized { error: { code, message } } responses
│   │   └── assessmentService.ts
│   ├── app/
│   │   ├── page.tsx           # Candidate onboarding (/)
│   │   ├── assessment/        # Timed coding workspace (/assessment)
│   │   ├── reviewer/          # Reviewer roster (/reviewer) & detail (/reviewer/sessions/[id])
│   │   └── api/               # Thin Next.js App Router API route handlers
│   └── components/            # OnboardingForm, AssessmentWorkspace, CodeEditor, CountdownTimer, SafeCodeBlock, Reviewer*
├── tests/
│   ├── unit/                  # Vitest unit tests (12 tests across 3 files)
│   ├── integration/           # Vitest API route integration tests (5 tests in 1 file)
│   └── e2e/                   # Playwright E2E happy-path test (1 test in 1 file)
└── docs/                      # TEST_MATRIX.md, BUG_LOG.md, WALKTHROUGH.md, UC_TRACEABILITY.md, AI_CONVERSATION_LOG.md, screenshots/
```

---

## Tech Stack Rationale

- **Next.js (App Router) + TypeScript (`strict: true`)**: Single cohesive codebase for candidate UI, reviewer dashboard, and typed JSON API handlers without separate CORS/deployment plumbing.
- **Zod**: Shared runtime validation and static type inference across `src/core` event schemas and `src/server` API request bodies.
- **`better-sqlite3` behind Repository Interfaces**: Fast synchronous ACID transactions in SQLite for race-safe atomic updates (`UPDATE ... WHERE status = 'in_progress'`), paired with an identical `InMemory` repository implementation for isolated Vitest runs and `globalThis` hot-reload fallback.
- **Vitest + Playwright**: Fast unit/integration feedback on domain rules and API contracts, plus real Chromium E2E verification of timers, telemetry, and DOM rendering.
- **PrismJS (`Prism.tokenize`) + Plain CSS**: Lightweight syntax tokenization rendered exclusively as React JSX `<span>` nodes (never `dangerouslySetInnerHTML`), keeping reviewer code rendering XSS-safe with zero UI library overhead.

---

## Local Setup & Environment Variables

### Prerequisites
- **Node.js 18.18+** (tested on Node v22.18.0 and npm 10.9.3)

### Setup Steps
1. Copy `.env.example` to `.env.local` (never commit secrets):

   ```bash
   cp .env.example .env.local
   ```

2. Configure environment variables:

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `REVIEWER_KEY` | Yes (for `/reviewer` & `/api/reviewer/*`) | — | Shared secret checked via constant-time comparison against `x-reviewer-key`. |
| `DATABASE_PATH` | No | `./data/assessment.db` | Path to SQLite DB file, `:memory:`, or `memory` to force the in-memory repository. |
| `TEST_SNAPSHOT_INTERVAL_MS` | No (test-only) | `30000` | Optional override (minimum `200` ms) used by Playwright E2E to shorten the snapshot interval without modifying production defaults. |

3. Install dependencies and Playwright Chromium:

   ```bash
   npm install
   npx playwright install chromium
   ```

4. Run the development or production server:

   ```bash
   npm run dev
   # or production mode:
   npm run build
   npm run start
   ```

Open [http://localhost:3000](http://localhost:3000) for candidate onboarding and [http://localhost:3000/reviewer](http://localhost:3000/reviewer) for the reviewer dashboard.

---

## Test & Verification Commands

| Command | Scope | Verified Count |
| :--- | :--- | :--- |
| `npm run test` | Run all Vitest unit and integration tests | `17` passed (`4` files) |
| `npm run test:unit` | Run pure `src/core` unit tests (`tests/unit`) | `12` passed (`3` files) |
| `npm run test:integration` | Run API route integration tests (`tests/integration`) | `5` passed (`1` file) |
| `npm run test:e2e` | Run Playwright Chromium E2E test (`tests/e2e/assessment.spec.ts`) | `1` passed (`1` file) |
| `npm run lint` | Run ESLint (`next lint`) | `0` warnings/errors |
| `npx tsc --noEmit` | Run strict TypeScript typecheck | `0` errors |
| `npm run build` | Build production Next.js bundle | `11/11` routes built |

---

## API Reference

All endpoints validate JSON payloads with Zod and return `{ "error": { "code": "...", "message": "..." } }` on failure.

| Method & Endpoint | Auth | Purpose | Key Status Codes |
| :--- | :--- | :--- | :--- |
| `POST /api/sessions/start` | Optional `Bearer <token>` | Validate onboarding (`name`, `email`, `consent: true`) and start 15m server-timed session, or resume active session when active Bearer token is provided. | `201` created, `200` resumed, `400` validation error |
| `GET /api/sessions/state` | `Bearer <token>` | Return live status (with lazy expiry), `deadlineAt`, `serverNow`, and saved/submitted code for refresh recovery. | `200`, `401`, `403` (mismatched `sessionId`) |
| `POST /api/sessions/events` | `Bearer <token>` | Ingest up to 50 telemetry events (`integrity_blur`, `integrity_focus`, `clipboard_paste`, `snapshot`). Accepts valid items and reports malformed ones in `rejected`. Rate-limited per session. | `200`, `400`, `401`, `403` (expired/forbidden), `409` (submitted), `429` |
| `POST /api/sessions/submit` | `Bearer <token>` | Atomic conditional submit (`WHERE status = 'in_progress'`). Marks `late: true` if submitted after `deadline + 10s grace`. Idempotent `409` on duplicate submits. | `200`, `400`, `401`, `403`, `409` (`{ error, submittedAt }`) |
| `GET /api/reviewer/sessions` | `x-reviewer-key` | List all sessions (`id`, `name`, `email`, `status`, `score`, `flagCount`, `late`, `startedAt`) without exposing tokens. | `200`, `401` |
| `GET /api/reviewer/sessions/:id` | `x-reviewer-key` | Return candidate details, code, computed `flags`, and chronological `events` (resilient to corrupt records). | `200`, `401`, `404` |
| `PATCH /api/reviewer/sessions/:id/score` | `x-reviewer-key` | Save reviewer score (`0–100` integer). | `200`, `400`, `401`, `404` |

---

## Design Decisions

1. **Late-Submission Policy**: Submissions received after `deadline_at + SUBMIT_GRACE_MS (10s)` are **accepted, persisted, and marked `late = true` + flagged** rather than discarded with a hard error. In real assessments, candidates on flaky networks may hit `00:00` offline and reconnect seconds/minutes later; preserving their work while transparently flagging the late timestamp avoids false-zero penalties while giving reviewers full visibility.
2. **Lazy Expiry (No Cron)**: Database rows remain `in_progress` until submitted. Reads (`GET /api/sessions/state`, `POST /api/sessions/events`, reviewer queries) compute effective status via `core/timer.ts` `resolveStatus(session, now)` (`now > deadlineAt + grace` → `expired`), avoiding background schedulers and allowing late network-recovery submissions to succeed atomically.
3. **In-Memory vs SQLite Behind Repositories**: `SessionRepository` and `EventRepository` decouple service logic from storage. Production uses `better-sqlite3` (with WAL mode and atomic SQL `WHERE status = 'in_progress'` updates); tests use `InMemory` repositories for millisecond deterministic runs, and `getRepositories()` falls back automatically to a `globalThis` `InMemory` singleton if native SQLite fails to load.
4. **Scoring Approach**: Automated test execution of arbitrary untrusted candidate JavaScript in the server process is intentionally out of scope for security; instead, reviewers inspect the syntax-highlighted solution and record a `0–100` score via `PATCH /api/reviewer/sessions/:id/score`.
5. **Synthetic Canvas Snapshots**: Snapshots are synthetic `160x90` canvas frames generated every 30 seconds (`event type: "snapshot"`, `mode: "canvas"`) containing a UTC timestamp, short hash, and tiny JPEG thumbnail (`<= 12 KB`), keeping telemetry lightweight, deterministic, and independent of client webcam hardware. The reviewer timeline also continues to parse and render historical `mode: "webcam"` snapshot events cleanly.

---

## Known Limitations

- **Timeline arrival timing, batching, and background throttling**: Events are ordered and anchored in the reviewer timeline by server arrival time (`server_ts`) alongside `client_ts`. Because the client queues events and flushes in 5-second batches—and browsers throttle `setInterval` timers in background tabs—events can arrive in bursts with slight delivery lag relative to the candidate's immediate action.
- **Dependency audit advisories (`npm audit`)**: `npm audit` currently reports `6` advisories (`2 moderate`, `2 high`, `2 critical`) in transitive dependencies; these were **not** force-upgraded (`npm audit fix --force`) to avoid breaking Next.js 15 / ESLint 9 peer compatibility.
- **Single-instance rate limiter & `InMemory` fallback**: The rate limiter (`src/server/rateLimit.ts`) and fallback store live in Node process memory (`globalThis`), suitable for single-node deployments; multi-instance scaling would move them to Redis and Postgres.
- **Reviewer auth**: Uses a single shared `REVIEWER_KEY` header rather than per-reviewer RBAC accounts/SSO.

## What I Would Do With More Time

- **Optional live webcam capture**: Add explicit opt-in webcam frame capture (`getUserMedia({ video: true })`) with hardware/permission diagnostics and fallback to synthetic `canvas` snapshots (the reviewer timeline already supports `mode: "webcam"`).
- **Sandboxed code execution**: Evaluate candidate solutions against hidden test cases inside an isolated WebAssembly or container worker sandbox.
- **Question bank**: Replace the single configured prompt in `src/core/config.ts` with a `questions` table and per-session assignment.

---

## AI Usage Disclosure

- **Tools used**: Antigravity / Claude & Gemini coding assistants.
- **What they were used for**: AI tools were used for planning and for generating the first pass of code, tests, and documentation (architecture scaffolding, `src/core` pure logic, repository/API routes, UI components, Vitest/Playwright tests, and markdown deliverables).
- **Conversation log**: See [docs/AI_CONVERSATION_LOG.md](docs/AI_CONVERSATION_LOG.md) and `<https://claude.ai/share/13d2e44a-52dc-46b8-b20c-535f9056899c>`.
- **Review & Ownership**: The author reviewed, tested, and owns all code, architectural decisions, and test results in this repository.

## Screen Recording 
https://drive.google.com/file/d/1u48ylU7Gs8Van3ehj3LpVZ0Vjfhdi4qP/view?usp=drive_link
