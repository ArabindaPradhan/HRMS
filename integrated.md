# Integration & Progress Tracker (`integrated.md`)

> **Living Document**: Review and update this checklist after implementing or verifying any feature.
> Legend: `[ ]` Not Started | `[~]` In Progress / verification blocked | `[x]` Implemented (not a production-readiness sign-off)

## 1. Documentation & Deployment Config
- [x] `plan.md` — Master architecture & phased plan
- [x] `APIs.md` — REST API contract
- [x] `filestructure.md` — Monorepo file tree
- [x] `integrated.md` — Living integration tracker
- [x] `render.yaml` — Render PostgreSQL + Web Service + Static Site blueprint

## 2. Database & Backend (`backend/`)
- [x] PostgreSQL schema (`users`, `teams`, `projects`, `tasks`, `time_logs`, `leaves`, `attendance`, `attendance_regularizations`, `hr_policies`, `refresh_tokens`, `desktop_handoffs`)
- [x] Idempotent migration & seed script (`src/db/migrate.js`, `src/db/seed.js`)
- [x] Auth API (`login`, `refresh` token rotation, `logout` revocation, `me`, `change-password`)
- [x] Employees HR API (`GET`, `POST`, `PATCH`, `DELETE /api/employees`)
- [x] Teams API (`GET`, `POST`, `PATCH`, member assignment)
- [x] Tasks API (`GET`, `POST`, `PATCH` target_minutes/status, `DELETE`)
- [x] Timers & TimeLogs API (`active`, `start`, `heartbeat`, `stop`, `logs`) + Auto-Attendance check-in
- [x] Leaves API (`GET`, `POST`, `PATCH` approve/reject)
- [x] Attendance API (`GET`, `check-in`, `check-out`)
- [x] Projects API (`GET`, `POST`, `PATCH /api/projects`) + tasks under projects
- [x] HR Policies API (`GET`, `PATCH /api/policies`) + leave & regularization quota enforcement
- [x] Attendance Regularizations API (`GET`, `POST`, `PATCH /api/regularizations`)
- [x] Pagination (`page`, `limit`, `totalPages`) across list endpoints and Web UI
- [x] Attendance Calendar + Shift Details + Regularization UI
- [x] Reports Summary API (`GET /api/reports/summary`)

## 3. Role-Based Web Portal (`frontend/`)
- [x] Auth context & Login screen
- [x] Role-based navigation shell (`HR`, `TEAM_LEADER`, `EMPLOYEE`)
- [x] Dashboard overview (role-specific KPIs & target-vs-actual summary)
- [x] HR: Employee onboarding, editing, deactivation/deletion
- [x] HR / TL: Team creation, member assignment & hover reporting hierarchy (TL → Senior → Member → Intern)
- [x] TL / Employee: Project grouping, task assignment, Adjust Time modal (`PATCH /api/tasks/:id`), finished & exceeded indicators
- [x] Employee / HR / TL: Leave application, annual quota enforcement & approval workflow
- [x] Employee / HR / TL: Attendance monthly calendar, Shift Details, Regularization requests & approval
- [x] HR: Company Leave, Shift & Regularization Policy configuration (`PoliciesPage.jsx`)
- [x] Fixed-height paginated tables with `Rows` selector (`8 / 10 / 20 / 50`) and non-squishing empty states

## 4. Electron Desktop Timer App (`desktop/`)
- [x] Electron Main process + System Tray background persistence (close minimizes to tray)
- [x] Employee login screen (connects to Backend API)
- [x] Assigned task list with Target Time display, Team/Project summary, and Completed (Within Time / Exceeded) tab
- [x] Single-use 60s Desktop-to-Web SSO handoff button for Leaves & Attendance portal
- [x] Start Timer -> runs in background with live elapsed vs. target indicator
- [x] Periodic heartbeat sync (`/api/timers/heartbeat`)
- [x] Stop / Finish Task -> records server timestamp & shows Within Time / Exceeded result

## 5. End-to-End Integration Checks
- [x] Backend syntax check (`node --check` on all `backend/src/**/*.js`)
- [x] Frontend production build (`npm run build` -> `frontend/dist`)
- [x] Desktop Electron syntax check (`node --check` on `main.js`, `preload.js`, `renderer/app.js`)
- [x] Live PostgreSQL migration + seed + E2E API run (verified against disposable `hrms_test` DB; auto-dropped after run)
- [x] Multi-TL & permission-isolation automated test suite (`backend/tests/integration.test.js`; all 7 test groups passing)
- [~] Electron Windows NSIS installer builds with Electron 45 / electron-builder 26; artifact is unsigned until a code-signing certificate is configured

## 6. Production Readiness Review
- [x] Static review recorded in `production-readiness-review.md`
- [x] Backend integration verification passed in disposable `hrms_test` DB (`npm run test:setup` + `npm test`, then dropped)
- [x] P0 team membership/task reassignment boundaries and production CORS/JWT defaults fixed and verified via integration suite
- [~] Web refresh credentials moved to HttpOnly cookies; Electron tokens moved to OS-encrypted storage; browser access token held in memory
- [~] Task archive, assignment/state validation, leave date/review validation, attendance checkout, and deactivation history retention implemented
- [x] Backend/frontend production dependency audits: 0 reported vulnerabilities; Electron builder transitive dependency overrides included
- [x] Render Blueprint moved off expiring/free compute to paid always-on API and Postgres plans; review recurring cost before approving a Render Blueprint deployment
- [ ] Audit trail, company timezone policy, distributed rate limiting, full staging coverage, and operational sign-off
- [ ] Staging deployment, packaged Electron recovery, backup/restore, and operational sign-off

Backend integration tests now refuse to run unless `TEST_DATABASE_URL` points at a dedicated database with a name ending in `_test`. Prepare it with `npm run test:setup`, then run `npm test` from `backend/`. The local PostgreSQL container currently has `hrms` and `postgres`; no `_test` database was found during the latest check, so the suite was not run against either shared database.
