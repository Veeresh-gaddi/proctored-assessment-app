# Visual Walkthrough

Step-by-step walkthrough of the candidate assessment experience and internal reviewer dashboard, captured from a live Chromium session backed by SQLite.

---

## 1. Candidate Onboarding (`/`)

- Displays candidate **Full Name**, **Email Address**, and the mandatory consent checkbox: *"I consent to webcam and screen monitoring during this assessment."*
- Inline validation prevents starting until all fields are valid (`Start Assessment` stays disabled).
- The 15-minute server timer does **not** begin until `POST /api/sessions/start` confirms creation and returns `{ sessionId, token, startedAt, deadlineAt, serverNow }`.

![Candidate Onboarding](screenshots/01-onboarding.png)

---

## 2. Assessment Workspace (`/assessment`)

- **Top header & optional camera bar**: Displays the `Monitoring active` pill (indicating whether the camera or placeholder mode is active), deadline-anchored `mm:ss` countdown (turns red below `01:00`), and a non-blocking **Enable camera** bar (`CameraPermission`) showing one of three status lines:
  - `Camera: not enabled (using placeholder snapshots)`
  - `Camera: active`
  - `Camera: blocked or unavailable (using placeholder snapshots)`
- **Left panel**: Coding prompt (*First Non-Repeating Character*) with examples.
- **Right panel**: Monospace code editor (`Tab` inserts 2 spaces, `onPaste` captures clipboard length safely), language badge, and local draft autosave indicator.
- **Snapshots & privacy**: Every 30 seconds, the workspace captures either a downscaled (`160x90`) webcam frame (`mode: "webcam"`) if the camera stream is live, or a synthetic timestamped canvas frame (`mode: "canvas"`) otherwise. Only metadata, a short hash, and a tiny JPEG thumbnail (`<= 12 KB`) are queued into `POST /api/sessions/events` every 5 seconds (and on `pagehide`/`beforeunload`). All camera tracks are stopped on submit, expiry, and unmount.

![Assessment Workspace](screenshots/02-assessment-workspace.png)

---

## 3. Submission Confirmation & Offline Resilience (`/assessment`)

- Clicking **Submit Assessment** (or reaching `00:00`) locks the editor (`readOnly`), flushes buffered telemetry, and posts to `POST /api/sessions/submit`.
- If offline, the UI caches the code in `localStorage`, displays `"Network issue, retrying..."`, retries with exponential backoff and on the `online` event, and treats `409` duplicate responses as `"Already submitted"`.
- Once confirmed, the session locks and displays the submitted timestamp and read-only solution.

![Submission Confirmation](screenshots/03-submission-confirmation.png)

---

## 4. Reviewer Dashboard (`/reviewer`)

- Protected by `REVIEWER_KEY` (prompt stored in `sessionStorage`, sent via `x-reviewer-key`).
- Displays candidate roster with color-coded status badges (`In-Progress`, `Submitted`, `Expired`), score, integrity flag count, late indicator, and start timestamp. Auto-refreshes every 10 seconds.

![Reviewer Dashboard](screenshots/04-reviewer-dashboard.png)

---

## 5. Reviewer Session Detail (`/reviewer/sessions/[id]`)

- Shows candidate metadata, reviewer score input (`0–100` saved via `PATCH /api/reviewer/sessions/:id/score`), and computed integrity summary badges from `src/core/flags.ts`.
- Renders submitted code via `SafeCodeBlock` (`Prism.tokenize` rendered as React JSX nodes — never `dangerouslySetInnerHTML`).
- Displays chronological integrity timeline with distinct color accents, server time, and relative offset (`+mm:ss.t`), including graceful `! Unreadable event` fallback rows for corrupt database records.

![Reviewer Session Detail](screenshots/05-reviewer-session-detail.png)
