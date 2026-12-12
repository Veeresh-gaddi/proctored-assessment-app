# Bug Log

Real defects and edge cases reproduced and resolved during development and verification.

---

## BUG-01: Buffered Telemetry Events Dropped on Offline Submit Retry

- **Symptom**: During browser verification of `UC-05` + `UC-02`, when a candidate switched tabs (`integrity_blur`/`integrity_focus`) and pasted code (`clipboard_paste`), then went offline before the 5-second periodic flush timer fired and clicked **Submit Assessment**, the subsequent automatic retry upon reconnecting submitted the code (`200 OK`) — but the reviewer timeline showed `0` blur/focus and `0` paste events.
- **Root Cause**:
  1. In `src/components/AssessmentWorkspace.tsx`, `performSubmit(submittedCode, reason)` guarded telemetry flushing with `if (reason !== 'retry') { await flushEvents(false); }`. When the initial manual submit failed offline and scheduled a `'retry'`, the retry call skipped `flushEvents(false)` and immediately called `POST /api/sessions/submit`, locking the session on the server (`status = 'submitted'`). Any buffered events remained stuck in `localStorage` and would be rejected (`409`) thereafter.
  2. `flushEvents` only sent a single `MAX_EVENT_BATCH` slice (`50`) per call instead of draining all queued batches before submission.
- **Fix**: Updated `flushEvents` to loop until `queueRef.current` is drained (or an error/terminal status occurs), and removed the `reason !== 'retry'` guard in `performSubmit` so every submission attempt (manual, auto-expire, or offline retry) flushes buffered telemetry before `POST /api/sessions/submit`.
- **Prevention**: Re-ran browser verification (`verify_ucs.mjs`) simulating offline submit after blur/focus/paste events prior to the 5s flush window; confirmed `blurCount === 1`, `focusCount === 1`, and `pasteCount === 3` all appeared in the reviewer timeline after reconnect.

---

## BUG-02: Duplicate Blur/Focus Signals & Same-Millisecond Overlap from `visibilitychange` + `window.blur`

- **Symptom**: Switching browser tabs or clicking outside the viewport fires both `document.visibilitychange` (`hidden`) and `window.blur` within `0–1 ms` (and correspondingly `visible` + `window.focus` on return), producing duplicate `integrity_blur` counts that inflate tab-switch flags and potentially overlap timestamps (`focusTs <= blurTs`).
- **Root Cause**: Registering independent DOM listeners without state-transition tracking emits one event per browser signal rather than one event per logical focus transition.
- **Fix**:
  1. Added a pure `pairBlurFocus()` reducer in `src/core/events.ts` that collapses consecutive duplicate states, discards orphan leading focuses, and guarantees strictly increasing, non-overlapping timestamps (`Math.max(ts, lastTs + 1)`).
  2. Added `isBlurredRef` + `lastTelemetryTsRef` monotonic state gating in `src/components/AssessmentWorkspace.tsx` so duplicate DOM events collapse before entering the client queue.
- **Prevention**: Added unit test `"pairs rapid alternating blur/focus events and dedupes duplicate signals without overlapping timestamps"` in `tests/unit/events.test.ts`, plus duplicate `blur`/`focus` dispatch assertions (`toHaveCount(1)`) in `tests/e2e/assessment.spec.ts`.

---

## BUG-03: Direct DOM Value Mutation in Controlled `<textarea>` Desynchronized React 19 Input State

- **Symptom**: During initial Playwright E2E execution, `Submitted Code` on `/reviewer/sessions/[id]` contained the starter template instead of the pasted solution even though `editor.fill(solutionCode)` was called right after dispatching a `ClipboardEvent('paste')`.
- **Root Cause**: The test's `editor.evaluate()` helper set `textarea.value = text` before Playwright's `editor.fill(solutionCode)`. Mutating `.value` directly updated React 19's internal `_valueTracker`, causing Playwright's subsequent `fill()` input event to be treated as unchanged by React's controlled component handler.
- **Fix**: Updated `tests/e2e/assessment.spec.ts` so `editor.evaluate()` only dispatches the `ClipboardEvent('paste')` (capturing `clipboard_paste` telemetry) without mutating `.value`, letting `await editor.fill(solutionCode)` drive React's controlled `onChange` cleanly.
- **Prevention**: Asserted `await expect(page.getByTestId('submitted-code')).toContainText('firstNonRepeatingChar')` in `tests/e2e/assessment.spec.ts`.

---

## BUG-04: On-Demand `next dev` Compilation Exceeded Default 5s Playwright Navigation Assertion

- **Symptom**: First-time navigation from `/reviewer` to `/reviewer/sessions/[id]` during Playwright E2E timed out at `5000ms` on `expect(page).toHaveURL(/\/reviewer\/sessions\/.+$/)` while Next.js dev server compiled the dynamic `[id]` route (`prismjs` bundle) on demand.
- **Root Cause**: `playwright.config.ts` runs `next dev` so `npm run test:e2e` works without a prior build step, and initial compilation of `/reviewer/sessions/[id]` took slightly over 5 seconds on Windows.
- **Fix**: Set `{ timeout: 15_000 }` on the first dynamic route transition assertion in `tests/e2e/assessment.spec.ts` and verified production pre-built performance with `npm run build`.
- **Prevention**: Keep `npm run test:e2e` passing reliably on cold dev starts with explicit 15s route-navigation timeout.

---

## BUG-05: Header Countdown Continued Rendering After Assessment Submission

- **Symptom**: On the `"Assessment Submitted"` confirmation screen (including after reloading a submitted session), the header countdown (`CountdownTimer`) remained visible and continued displaying ticking time instead of stopping when the assessment completed.
- **Root Cause**: `AssessmentWorkspace.tsx` unconditionally rendered `<CountdownTimer>` in the header regardless of `session.status` (only passing `active={!isSubmitted}`), so the timer box stayed mounted with stale/last remaining time on submitted or expired sessions, and `handleAutoExpire` only checked `isSubmittedRef.current` without checking `status !== 'in_progress'` or an active/in-flight submission guard.
- **Fix**:
  1. Updated `src/components/AssessmentWorkspace.tsx` to render `<CountdownTimer>` only when `session.status === 'in_progress'`, and render a static `Completed` badge (`data-testid="completed-badge"`) otherwise.
  2. Updated `src/components/CountdownTimer.tsx` to clear its interval immediately on expiry (`next <= 0`), unmount, or when `active` becomes `false`, and guarded `handleAutoExpire` + `performSubmit` with `isSubmittingRef`, `isSubmitInFlightRef`, and `status === 'in_progress'` checks.
- **Prevention**: Added Playwright assertions in `tests/e2e/assessment.spec.ts` verifying `countdown-timer` is not visible and `Completed` is displayed both immediately after submission and after reloading the submitted session.

---

## BUG-06: Camera Failure Reason Swallowed and Permission Changes Ignored Without Reload

- **Symptom**: When `getUserMedia({ video: true })` failed (whether due to browser permission denial, missing hardware, another app / OS privacy lock, or unsupported context), the UI always displayed a generic `"Camera: blocked or unavailable (using placeholder snapshots)"` message with zero console warnings, never waited for `<video>` `loadedmetadata` readiness before marking the camera active, and did not track `navigator.permissions.query({ name: 'camera' })` `'change'` events when site permissions changed in browser settings.
- **Root Cause**:
  1. `handleEnableCamera` in `src/components/AssessmentWorkspace.tsx` called `classifyCameraError(err)` and discarded its return value, never logged `console.warn`, and collapsed every failure into a single `'unavailable'` string.
  2. `src/core/camera.ts` did not classify DOMException `'NotSupportedError'` into `'UnsupportedError'` or format per-error status labels.
  3. `AssessmentWorkspace.tsx` did not subscribe to `navigator.permissions.query({ name: 'camera' })` `'change'` events, did not await `<video>` `loadedmetadata` (`videoWidth > 0`) before switching to `'active'`, and lacked an async attempt guard for React Strict Mode double-mounting.
- **Fix**:
  1. Added `classifyCameraFailure()` and detailed `getCameraStatusLabel()` messages in `src/core/camera.ts` for `NotAllowedError`, `NotFoundError`, `NotReadableError`, `NotSupportedError` / insecure context, and any other error name.
  2. Updated `AssessmentWorkspace.tsx` and `CameraPermission.tsx` so every click of **Enable camera** clears prior failure state and calls `getUserMedia({ video: true })` fresh, logs `console.warn`, awaits `<video>` `loadedmetadata` + `play()` with `enableAttemptRef` Strict Mode gating, requires `readyState >= 2 && videoWidth > 0` for `Mode: webcam`, and watches `navigator.permissions.query({ name: 'camera' })` `'change'` events (wrapped in `try/catch`).
- **Prevention**: Added `tests/e2e/camera-recovery.spec.ts` (deny -> assert `NotAllowedError` + `console.warn` -> grant permission -> retry **Enable camera** without reload -> assert `Camera: active` & `Mode: webcam`) and expanded `tests/unit/camera.test.ts` and `tests/e2e/assessment.spec.ts`.
