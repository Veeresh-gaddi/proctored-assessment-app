# AI Conversation Log

Summary of the user prompts and engineering actions taken in this workspace session.

> Note: If an external chat share link is required, also paste it into the `<paste Claude chat share link>` placeholder in [README.md](../README.md).

---

### Turn 1 — Initial Specification & Implementation Plan Request
- **User prompt**: Provided the full specification for the **Proctored Assessment Web App** (product goal, Next.js/TypeScript/Zod/SQLite stack, `core`/`server`/`app`/`components` architecture, data model, API contracts, candidate & reviewer UI, tests, and documentation deliverables) and asked for a short implementation plan before writing code.
- **Actions**: Inspected the empty workspace (`Node v22.18.0`, `npm 10.9.3`), proposed the layered architecture, folder structure, data model, API contracts, and 7-phase commit plan, and waited for approval.

### Turn 2 — Plan Approval & Full Implementation (Phases 1–7)
- **User prompt**: Approved the plan (`"yes"`).
- **Actions**:
  - `c2a094e` (`chore:`): Initialized git, Next.js 15 TypeScript strict scaffold, Vitest, Playwright, ESLint, Prettier, `.env.example`, and `.gitignore`.
  - `79234a8` (`feat:`): Implemented pure `src/core` modules (`config.ts`, `types.ts`, `timer.ts`, `flags.ts`, `events.ts`) and Vitest unit tests (`tests/unit/`).
  - `6a9ab34` (`feat:`): Implemented `SessionRepository` & `EventRepository` (`sqlite.ts`, `memory.ts`, `globalThis` singleton), constant-time auth (`auth.ts`), sliding-window rate limiter (`rateLimit.ts`), `AssessmentService`, thin `/api/*` route handlers, and Vitest integration tests (`tests/integration/api.test.ts`).
  - `f56adc0` (`feat:`): Built candidate UI (`OnboardingForm`, `AssessmentWorkspace`, `CodeEditor`, `CountdownTimer`, `storage.ts`).
  - `cd75972` (`feat:`): Built reviewer UI (`ReviewerDashboard`, `ReviewerSessionDetail`, `SafeCodeBlock` using `Prism.tokenize` React spans).
  - `3ef8b2d` (`test:`): Added Playwright E2E happy-path test (`tests/e2e/assessment.spec.ts`) and fixed `BUG-03` & `BUG-04`.
  - `7da171e` (`fix:`): Reproduced and fixed `BUG-01` (offline submit retry now drains queued telemetry batches before locking the session).
  - `3179db7`, `8ef3d20`, `c7e672a`: Formatted codebase with Prettier, removed unused parameter warning, captured walkthrough screenshots, and wrote initial documentation.

### Turn 3 — Fix Countdown Running After Submission
- **User prompt**: Reported that on the `"Assessment Submitted"` screen, `CountdownTimer` kept running after submission, and requested rendering it only while `status === 'in_progress'`, showing a static `Completed` badge otherwise, guarding `onExpire`, adding E2E assertions, updating `BUG_LOG.md`, and committing.
- **Actions**: Updated `AssessmentWorkspace.tsx`, `CountdownTimer.tsx`, `tests/e2e/assessment.spec.ts`, and `docs/BUG_LOG.md` (`BUG-05`), verified lint/tsc/tests/E2E, and committed `482900b` (`fix: stop countdown after submission`).

### Turn 4 — Add Optional Camera Permission Step
- **User prompt**: Requested adding an explicit, optional, non-blocking camera-permission step (`Enable camera` button, status lines, `getUserMedia({ video: true })`, track cleanup, unit + Playwright fake-device/denied tests, and doc updates).
- **Actions**: Implemented `src/core/camera.ts`, `src/components/CameraPermission.tsx`, `AssessmentWorkspace.tsx` integration, `tests/unit/camera.test.ts`, `tests/e2e/webcam.spec.ts`, and doc updates; verified all tests and committed `9ab7170` (`feat: add optional camera permission step`).

### Turn 5 — Diagnose and Fix Camera Diagnostics & Reliability
- **User prompt**: Reported that Chrome on Windows showed `"Camera: blocked or unavailable"` even with site permission allowed, and requested investigating, reproducing, fixing error reporting/readiness/`permissions.query` sync/Strict Mode safety, updating docs, and committing.
- **Actions**: Reproduced opaque error swallowing and `NotSupportedError` handling, added `classifyCameraFailure()`, `console.warn`, `<video>` `loadedmetadata`/`loadeddata` readiness gating, `permissions.query` `'change'` subscription, `src/app/icon.svg`, and `tests/e2e/camera-recovery.spec.ts`; updated `BUG_LOG.md` (`BUG-06`), `README.md`, and `TEST_MATRIX.md`, and committed `d7c92a3` (`fix: make camera enable reliable and report real failure reason`).

### Turn 6 — Remove Optional Webcam Capture & Return to Synthetic Snapshots
- **User prompt**: Noted the target Windows machine has no detectable camera (`NotFoundError`) and the brief accepts synthetic snapshots; requested removing the camera UI and all webcam/getUserMedia code while keeping synthetic 30s canvas snapshots, honest `"Monitoring active"` indicator, legacy `mode: "webcam"` reviewer support, updated E2E/docs, and committing.
- **Actions**: Removed `CameraPermission.tsx`, `src/core/camera.ts`, camera tests, and all `getUserMedia`/`<video>` code; preserved legacy `mode: 'webcam'` parsing in `events.ts` with a unit test; updated `assessment.spec.ts`, docs, and screenshots; verified all checks and committed `13aac51` (`refactor: remove optional webcam capture and keep synthetic snapshots`).

### Turns 7 & 8 — Suppress Extension-Induced Hydration Warnings
- **User prompts**: Requested adding `suppressHydrationWarning` (with explanatory comment) to the `<input>` elements and submit `<button>` inside the forms of `OnboardingForm.tsx` and `ReviewerDashboard.tsx` due to browser extensions injecting `fdprocessedid`.
- **Actions**: Added `suppressHydrationWarning` and the requested comments to `OnboardingForm.tsx` and `ReviewerDashboard.tsx`, verified lint/tsc/tests/E2E, and committed `306bfc6` and `70bd0ef`.

### Turn 9 — Final Submission Audit & Cleanup
- **User prompt**: Requested a full repo hygiene audit, camera-reference consistency check, `README.md` / `BUG_LOG.md` / `TEST_MATRIX.md` / `UC_TRACEABILITY.md` / `WALKTHROUGH.md` / `AI_CONVERSATION_LOG.md` audit, fresh screenshots without the camera bar, full automated verification (`lint`, `tsc`, `test`, `test:e2e`, `build`), live browser verification of every key flow including saving score `85`, and logical commits without pushing.
- **Actions**: Audited `git ls-files`, `.gitignore`, `npm audit` (`6` advisories), and all camera references; updated docs honestly; refreshed walkthrough screenshots; ran the full verification suite and live browser flow check; and committed cleanly without pushing.
