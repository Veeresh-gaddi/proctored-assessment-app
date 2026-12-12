# Proctored Technical Assessment Web App

A timed, single-question technical assessment platform built with **Next.js (App Router)**, **TypeScript (strict mode)**, **Zod**, and **SQLite (`better-sqlite3`)** with an automatic in-memory fallback. Candidates complete an authenticated 15-minute coding exercise while client-side telemetry records tab switches, clipboard pastes, and periodic snapshots; reviewers inspect submissions, computed integrity flags, and chronological event timelines behind a reviewer-key-protected dashboard.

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
│   ├── core/                  # Pure business logic (zero I/O): config, timer, flags, events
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
│   ├── unit/                  # Vitest unit tests for src/core
│   ├── integration/           # Vitest API route integration tests (InMemory + SQLite)
│   └── e2e/                   # Playwright E2E happy-path test
└── docs/                      # TEST_MATRIX.md, BUG_LOG.md, WALKTHROUGH.md, UC_TRACEABILITY.md, screenshots/
```

---

## Framework Rationale

- **Next.js (App Router) + TypeScript (`strict: true`)**: Single cohesive codebase for candidate UI, reviewer dashboard, and typed JSON API handlers without separate CORS/deployment plumbing.
- **Zod**: Shared runtime validation and static type inference across `src/core` event schemas and `src/server` API request bodies.
- **`better-sqlite3` behind Repository Interfaces**: Fast synchronous ACID transactions in SQLite for race-safe atomic updates (`UPDATE ... WHERE status = 'in_progress'`), paired with an identical `InMemory` repository implementation for isolated Vitest runs and `globalThis` hot-reload fallback.
- **Vitest + Playwright**: Fast unit/integration feedback on domain rules and API contracts, plus real Chromium E2E verification of timers, events, and DOM escaping.
- **PrismJS (`Prism.tokenize`) + Plain CSS**: Lightweight syntax tokenization rendered exclusively as React JSX `<span>` nodes (never `dangerouslySetInnerHTML`), keeping reviewer rendering XSS-safe with zero UI framework overhead.

---

## Local Setup & Environment Variables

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

| Command | Purpose |
| :--- | :--- |
| `npm run test` | Run all Vitest unit and integration tests |
| `npm run test:unit` | Run pure `src/core` unit tests (`tests/unit`) |
| `npm run test:integration` | Run API integration tests (`tests/integration`) |
| `npm run test:e2e` | Run Playwright Chromium E2E suite (`tests/e2e`) |
| `npm run lint` | Run ESLint (`next lint`) |
| `npx tsc --noEmit` | Run strict TypeScript typecheck |
| `npm run build` | Build production Next.js bundle |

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
5. **Optional Camera Permission, Fallback & Privacy**:
   - **Optional & Non-Blocking (Camera Only)**: Candidates may optionally click **Enable camera** inside `/assessment` (`CameraPermission`), which clears any prior camera failure state and calls `navigator.mediaDevices.getUserMedia({ video: true })` fresh (no microphone or audio capture). The app also subscribes to `navigator.permissions.query({ name: 'camera' })` `'change'` events (wrapped in `try/catch`) so browser site-setting updates reflect without requiring a page reload. The assessment timer starts strictly on `/api/sessions/start` confirmation and never waits on camera permission.
   - **Diagnostics & Graceful Fallback**: When `getUserMedia` or `MediaDevices` fails, `src/core/camera.ts` (`classifyCameraFailure`) logs a `console.warn` with the error name/message and reports the specific reason in the status bar (`permission blocked (NotAllowedError)`, `no camera found (NotFoundError)`, `camera in use by another app (NotReadableError)`, `unsupported or insecure context`, or the raw error name) while falling back seamlessly to synthetic timestamped canvas snapshots (`mode: "canvas"`). Live frames (`mode: "webcam"`) are drawn only after the hidden `<video>` element reaches `loadedmetadata` + `play()` (`readyState >= 2 && videoWidth > 0`). All camera tracks are stopped automatically on submit, expiry, and unmount.
   - **Privacy**: Snapshots are drawn onto a `160x90` canvas every 30 seconds (`snapshot` event type) and only metadata (`ts`, `mode`, `width`, `height`), a short hash, and a tiny JPEG thumbnail (`<= 12 KB`) are stored — never full-resolution images or video streams.

---

## Known Limitations & Future Improvements

- **Host OS & browser camera hardware dependencies**: Browser-based webcam capture still depends on host permissions outside the web app's control — including the Windows Camera privacy toggle, another desktop app (e.g., Zoom/Teams) holding exclusive access (`NotReadableError`), and the browser's saved site permission (`Allow` / `Only this time` / `Block`). When unavailable, the app logs the reason and falls back to `mode: "canvas"` placeholder snapshots without blocking the assessment.
- **Single-instance rate limiter & `InMemory` fallback**: The rate limiter (`src/server/rateLimit.ts`) and fallback store live in Node process memory (`globalThis`), suitable for single-node deployments; multi-instance scaling would move them to Redis and Postgres.
- **No automated sandboxed code runner**: Candidate solutions are evaluated by human reviewers rather than executed against hidden unit tests (would add an isolated WebAssembly/container worker sandbox with more time).
- **Single fixed question**: Currently serves one configured question from `src/core/config.ts`; supporting question banks would add a `questions` table and per-session assignment.
- **Reviewer auth**: Uses a single shared `REVIEWER_KEY` header rather than per-reviewer RBAC accounts/SSO.

---

## AI Usage Disclosure

> *Placeholder — edit before final submission to reflect your exact workflow:*
> - **Tools used**: [List AI assistants/IDE tools used, e.g., Antigravity / Gemini coding assistant]
> - **What they were used for**: [e.g., Scaffolding Next.js App Router structure, implementing core timer/flag/event modules, writing Vitest & Playwright test suites, and drafting documentation]
> - **Review & Ownership**: I have reviewed, tested, and understand all code, architectural choices, and test results in this repository.
