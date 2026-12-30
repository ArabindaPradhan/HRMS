# Production Readiness Review

**Review date:** 2026-12-28  
**Scope:** Current Markdown, Express/PostgreSQL backend, React frontend, Electron client, and Render blueprint.  
**Status:** Initial findings are being resolved. The code has since gained team/task authorization checks, fail-closed production config, scoped CORS, safer auth storage, login throttling, task archival, and leave/attendance validation. The test server now starts, but integration execution is blocked until a dedicated `_test` database is available. This is not a security certification.

## Remediation pass status

| Area | Code change | Verification |
|---|---|---|
| Team boundary enforcement | Leaders can only manage their own team; cross-team moves require HR; task reassignment checks assignee team | Static only; integration DB required |
| Production configuration | Production requires DB URL, 32+ character JWT secret, and explicit CORS origins; Render blueprint is scoped to the frontend | Static only; Render deploy not run |
| Account bootstrap | Production demo seed is blocked; added one-time bootstrap command that requires an empty users table | Static only; command not run |
| Auth credentials | Web refresh cookie is HttpOnly; access token remains in memory; Electron credentials are OS encrypted; login is throttled | Frontend/Electron build checks; browser and packaged Windows flows not run |
| Task and employee history | Tasks archive; employees deactivate; active timers block those operations | Static only; database scenarios pending |
| Leave and attendance | Date order/validity, overlap, review state, and open check-out transitions are checked | Static only; database scenarios pending |
| Test isolation | Integration suite requires a disposable `_test` database and setup script | Local PostgreSQL was reachable, but only `hrms` and `postgres` databases existed; no `_test` DB was available |
| Dependency advisories | Updated Zod, Electron, electron-builder, and vulnerable transitive packages | `npm audit`: 0 vulnerabilities in backend, frontend, and desktop |
| Windows packaging | Produced NSIS installer using Electron 45.8.2 / electron-builder 26.18.1 | Build passed; unsigned because no code-signing certificate is configured |
| Render availability | Blueprint uses paid API/Postgres plans and reproducible `npm ci` builds | Static config only; no Render deployment or restore test run |

## Executive assessment

The initial review found production blockers. A first remediation pass is in progress; do not deploy with employee data until the integration suite is repaired and remaining findings below are closed and verified.

## Findings, ordered by priority

### P0 — Initial findings; code remediation implemented, test verification pending

The numbered findings below preserve the initial audit snapshot. For current status, use the remediation table above and this update: P0 fixes are implemented in code but still need database-backed regression tests; password/auth storage, task state, leave/attendance validation, email normalization, generic errors, Render config, and packaging have since changed.

1. **Team boundary gap — mitigated in code; DB regression pending.** Leaders can only add unassigned employees to their led team and remove that team’s employees; HR alone can transfer members across teams. Team leader employee/task queries are scoped to led teams. See `backend/src/routes/teams.routes.js` and `backend/src/routes/tasks.routes.js`.
2. **Team leaders can reassign an accessible task to an employee outside their team.** `PATCH /api/tasks/:id` checks authorization against the task’s existing team, then accepts `assigned_to` without validating the new assignee’s team or refreshing `team_id`. This can create a cross-team task and inconsistent task ownership. Validate the destination employee and update `assigned_to`/`team_id` atomically. See `backend/src/routes/tasks.routes.js`.
3. **Production can silently use a known JWT secret.** `backend/src/config/env.js` falls back to `dev-secret-change-in-production`; startup does not reject it in production. Fail fast when required secrets are absent or weak. `render.yaml` generates a secret, but local/staging or a misconfigured deployment can still use the fallback.
4. **Render CORS is open to every origin.** `render.yaml` sets `CORS_ORIGIN: "*"`, while `index.js` converts that to reflect any requesting origin. Configure the exact deployed frontend origins per environment.
5. **Seed script installs shared known credentials and can overwrite demo passwords.** `backend/src/db/seed.js` uses `Password@123` and updates hashes on every seed run. Keep sample users out of production and add a one-time secure admin bootstrap path that requires a secret or controlled CLI input.

### P1 — Required for a dependable first release (some items remain open)

Current open P1/P2 work: define company timezone and abandoned-timer correction, add immutable audit events, add CSP and broad abuse controls, establish backup/restore and monitoring, sign the installer, and verify offline/reboot/update behavior. The task and leave/attendance guards listed in the baseline snapshot have received code fixes, but have not yet passed integration scenarios.

6. **Task and timer state transitions are not protected as one state machine.** Task PATCH can mark a task completed while a timer is running, reopen a completed task, or reassign it while its timer is active. `timers/stop` completes the task regardless of whether the task was changed in the meantime. Define allowed transitions and make task/timer updates transactional with row locks or conditional updates.
7. **Timer semantics differ from the plan.** Heartbeats are written but never used to recover, flag, or cap an abandoned timer. A PC restart can leave a timer open indefinitely and `/stop` counts all wall-clock time since start. Implement a clear crash/idle policy (manual recovery, heartbeat-based review, or explicit cap) and document how employees correct exceptions. Current code does not automatically stop an old timer.
8. **Leave validation and review transitions are incomplete.** Date values are unchecked strings; end-before-start, invalid dates, overlapping requests, and updates to already reviewed requests are accepted or delegated to PostgreSQL. Validate real dates and ordering, prevent invalid overlap according to policy, and permit review only from `PENDING` with an atomic conditional update.
9. **Attendance permits invalid transitions.** Checkout can be repeated and does not require `check_in`; check-in after checkout leaves the earlier checkout intact. Attendance dates use PostgreSQL `CURRENT_DATE`, which may not match the company’s local day. Define the company timezone and enforce check-in/out transitions idempotently.
10. **Hard deletion destroys HR history.** Deleting a user cascades to tasks, timers, leaves, and attendance. Prefer deactivation and retain audit history; define retention/export/deletion rules before handling real HR records.
11. **Auth storage is exposed to browser JavaScript.** Web access and refresh tokens are kept in `localStorage`, and Electron tokens are also stored in renderer `localStorage`. Any renderer XSS can read them. For web, move refresh credentials to secure, HttpOnly, SameSite cookies and keep access tokens short-lived/in memory; for Electron, use OS-backed credential storage behind a narrow IPC API. Add CSP and minimize renderer capabilities.
12. **Abuse controls are partial.** Login is throttled and JSON has a 100 KB cap, but general API rate limits and consistent free-text limits are still absent. Add distributed throttling if scaling beyond one backend instance, request IDs, and shared validation limits.
13. **Unhandled errors can expose database details.** `errorHandler.js` returns `err.detail` for constraint errors and `err.message` for unexpected errors. Return stable public error codes/messages and log details server-side only. Keep request bodies and credentials out of logs.
14. **PostgreSQL TLS disables certificate verification in production.** `db.js` uses `rejectUnauthorized: false`. Use the provider’s supported secure connection settings and verify the certificate chain where possible.
15. **Email uniqueness is case-sensitive while login is case-insensitive.** `users.email` has a normal unique constraint but login queries `LOWER(email)`. Add a normalized email column or unique index on `LOWER(email)` and normalize on all writes.
16. **Input and identifier validation is uneven.** Several route IDs use `Number()` without checking positive integer/finite values; date, enum query filters, and pagination parameters are not consistently validated. Use shared schemas and return 400 for malformed input.
17. **No audit trail for sensitive HR actions.** Role changes, employee deactivation, task target adjustments, membership changes, and leave decisions have no immutable actor/action history. Add an append-only audit table and capture actor, target, before/after, timestamp, and request ID.

### P2 — Product and operations readiness

18. **The employee UI has weak recovery and feedback.** Several pages swallow load errors; most mutations do not show pending/success/failure feedback; employee leave form is shown to HR/TLs too. Add role-specific actions, useful empty/error states, confirmation for sensitive actions, and accessible form validation.
19. **Team Leader UI needs regression review.** The API now allows safe own-team member actions and blocks cross-team transfers; verify the UI exposes only those actions and presents the HR-transfer response clearly.
20. **Reports are small and unbounded beyond fixed row limits.** Add date ranges and pagination for employees, leaves, tasks, attendance, and logs. Clarify whether active timers count elapsed time and whether “within target” is meaningful before completion.
21. **Electron deployment lifecycle needs packaging and recovery work.** No packaged Windows artifact has been verified; no startup-on-login behavior, signed installer/update channel, secure API URL policy, or tested offline/reboot recovery is documented. Add signed builds and a controlled update process before installing on 40 PCs.
22. **Render deployment needs operational readiness.** The backend starts with a schema script on every start; there is no DB readiness/liveness endpoint, graceful shutdown, backup/restore runbook, monitoring/alerting, or explicit staging environment. Add expand/contract migrations and operational runbooks.
23. **The source and document encodings appear inconsistent.** Several files display mojibake (`â€”`, `â†’`, etc.). Normalize repository files to UTF-8 and verify the built UI on Windows.

## Documentation mismatches to resolve

- `APIs.md` promises `GET /api/employees?team_id=` for HR and team-restricted access for team leaders; leaders’ `team_id` query is ignored, and their scope also includes their own `team_id` even when they do not lead that team.
- `APIs.md` describes task PATCH as team-restricted, but destination assignee/team checks are missing.
- `plan.md` describes heartbeat-based recovery and local session metadata; Electron currently stores tokens in localStorage and re-queries `/timers/active`, but no persisted offline recovery policy exists.
- `plan.md` says task sessions may be paused/resumed and actual duration is the sum of sessions. The stop endpoint supports a non-completing stop, but task status and abandoned timers need explicit rules.
- `integrated.md` labels PostgreSQL E2E and role-isolation testing “verified”; this review could not reproduce that result. Keep implementation status separate from verification status.

## Verification performed

**Latest verification update:** `node --check` passed for backend source/tests and Electron files; all backend route/bootstrap modules loaded; frontend Vite build passed; Windows NSIS packaging passed with a 121,453,609-byte unsigned installer. Backend, frontend, and desktop `npm audit` each reported zero vulnerabilities. The local PostgreSQL container is ready but contains no `_test` database, so integration assertions remain unrun.

**Implementation follow-up (2026-12-30):** Versioned migrations, company timezone handling, an append-only audit log, auth-version invalidation, atomic regularization quota checks, cross-year leave quota checks, a web password-change flow, and an HR stale-timer review queue have since been added. Stale timers are flagged after 120 seconds and require an HR-entered duration and reason to close. These changes have not yet been exercised against a disposable PostgreSQL database or deployed.

- `frontend`: `npm.cmd run build` — **passed** (Vite production bundle built).
- `desktop`: `node --check` on `main.js`, `preload.js`, and `renderer/app.js` — **passed**.
- `backend`: `npm.cmd test` — **blocked/failed** with `Test server failed to start` from `backend/tests/integration.test.js`; no scenario assertions ran. Diagnose child-process startup/DB availability and capture its stderr before treating this suite as a valid release gate.
- No production database, real Electron UI session, packaged installer, or Render deployment was available for verification.

## Recommended execution plan

1. **Security baseline:** fail-closed env config, exact CORS, production-safe seed/bootstrap, generic errors, rate limits, body limits, email normalization, secure token storage, and HTTPS/TLS verification.
2. **Authorization and integrity:** cover every object-level route with a role/team matrix; repair membership and task reassignment; define task/timer state transitions and atomicity; add leave/attendance constraints and audit events.
3. **Test foundation:** make tests use a dedicated disposable database, surface child server logs, add fixtures/cleanup in transactions, and add negative tests for HR/TL/employee cross-team access plus concurrency and malformed-input cases.
4. **User workflows:** role-specific pages, visible request states, leave/attendance validation, employee onboarding/reset flow, and accessible responsive UI.
5. **Operations and release:** readiness/liveness, graceful shutdown, migrations, backups/restore, monitoring, staging, signed Electron installer, update strategy, and documented incident/support procedures.

## Scenario matrix to add before release

- Role x endpoint matrix: anonymous, HR, leader of team A, leader of team B, employee in A/B, inactive account.
- Object ownership: foreign employee, foreign task, foreign leave, foreign attendance, foreign timer ID.
- Concurrent timer starts/stops, start vs task reassignment/completion, duplicate leave reviews, concurrent membership edits.
- Invalid and boundary inputs: malformed IDs/dates, reversed leave range, extreme target time, empty/oversized text, unknown query enums, repeated check-in/out.
- Auth lifecycle: invalid credentials, throttling, expiry, refresh rotation/replay, password change, deactivation, role change, logout.
- Client lifecycle: offline start/stop, app close to tray, forced quit, OS restart, sleep/resume, expired credentials, update failure, API outage.
- Deployment: empty DB migration, migration repeat, backup restore, DB outage, allowed/disallowed CORS origins, health checks, restart during active timer.
