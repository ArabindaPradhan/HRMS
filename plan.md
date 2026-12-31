# HRMS & Task Time-Tracking Platform — Master Plan

> **Living Document**: Review and update this plan whenever architecture, stack, or scope changes.

## 1. Project Overview
A lightweight, role-based **HRMS & Task Time-Tracking Platform** built for a **40-employee company** operating across **40 PCs**.
- **Web Portal (Unified, Role-Based)**: Single React web app that renders tailored views for **HR/Admin**, **Team Leaders**, and **Employees** based on the authenticated user's role.
- **Desktop Timer App (Electron)**: Installed on all 40 employee PCs. Employees log in, select an assigned task, start the timer, and let it run in the background (system tray) until they finish and stop the task.
- **Backend & Database**: Node.js + Express REST API backed by PostgreSQL, deployed on **Render** alongside the frontend.

---

## 2. Recommended Tech Stack

| Layer | Technology | Why |
| :--- | :--- | :--- |
| **Backend** | Node.js (v20+), Express.js | Fast, simple, natively supported on Render Web Services |
| **Database** | **PostgreSQL** (`pg` driver + SQL migrations) | Managed natively by Render; relational integrity for Users, Teams, Tasks, TimeLogs, Attendance, and Leaves; accurate time aggregations |
| **Validation & Auth** | `zod`, `jsonwebtoken` (JWT), `bcryptjs` | Strict request validation, stateless role-based auth across Web + Electron |
| **Web Frontend** | React + Vite + Tailwind CSS + React Router | Single codebase, fast builds, clean Render Static Site deployment |
| **Desktop App** | Electron + `electron-builder` | Cross-platform (Windows `.exe` for the 40 PCs), native System Tray background timer |
| **Hosting** | **Render** (`render.yaml` Blueprint) | Hosts PostgreSQL, Express API, and React Static Site in one place |

> **Why PostgreSQL over MongoDB?**
> Time-tracking and HRMS data are inherently relational (Employees belong to Teams; Tasks belong to Employees & Team Leaders; TimeLogs belong to Tasks & Employees). PostgreSQL ensures transactional safety (e.g., preventing an employee from running two active timers simultaneously) and makes target-vs-actual time reports trivial with SQL `SUM()` queries.

---

## 3. User Roles & Capabilities

### A. HR / Admin (`HR`)
- **Employee Onboarding & Management**: Create employees, assign roles (`HR`, `TEAM_LEADER`, `EMPLOYEE`), update profiles/salaries/departments, deactivate or delete employees.
- **Team Management**: Create teams, assign Team Leaders, add/remove team members.
- **Leave & Attendance Oversight**: View company-wide attendance logs, approve/reject leave requests.
- **Company Reports**: Overall productivity, attendance summaries, and task completion rates.

### B. Team Leader (`TEAM_LEADER`)
- **Team View**: View only employees belonging to their managed team(s).
- **Task Assignment**: Create tasks for specific team members with a **Target Time** (in minutes/hours) and priority/deadline.
- **Time Adjustment**: **Extend or reduce** a task's target time at any point (`target_minutes`).
- **Monitoring**: Track active timers, completed tasks, and whether each employee finished **within target time** or **exceeded target time**.
- **Team Leave Approval**: Review leave requests for their team members.

### C. Employee (`EMPLOYEE`)
- **Web Portal**:
  - View personal profile & team info.
  - View **Attendance** history (daily check-in/check-out & hours worked).
  - **Apply for Leave** and track approval status (`PENDING`, `APPROVED`, `REJECTED`).
  - View **Assigned Tasks**, **Finished Tasks**, and **Time Comparison** (Target Time vs. Actual Time, `WITHIN_TIME` vs `EXCEEDED`).
- **Electron Desktop App**:
  - Log in with company credentials.
  - View employee/team/project banner, task KPIs (open, completed, within time, exceeded), and both **Open** and **Completed** tasks with target vs. actual time.
  - Click **Start Timer** -> app minimizes/runs in the background (System Tray) showing elapsed time vs. target time.
  - Click **Stop / Finish Task** -> records exact stop time, updates task status, and shows whether the task was completed within target time or exceeded.
  - Click **Leaves & Portal** -> requests a 60-second single-use handoff code (`POST /api/auth/desktop-handoff`) and opens the Web Portal (`/sso?code=...`) in the browser without exposing tokens in the URL.

---

## 4. Core Architecture & Edge Cases

1. **Server-Authoritative Timestamps**:
   - Never trust the PC's local clock for billing/tracking. When `/api/timers/start` or `/api/timers/stop` is called, the backend records `NOW()` in UTC.
   - The Electron app calculates live elapsed UI ticks locally from `started_at` and sends a lightweight **heartbeat** every 30 seconds. Heartbeats are telemetry; they do not automatically truncate work sessions. A separate HR correction workflow is still required for abandoned sessions.
2. **Background Persistence (Electron)**:
   - Closing the Electron window hides it to the **System Tray** instead of quitting, so the timer keeps running uninterrupted.
   - The server owns active timer state. After restart or reconnect, Electron reloads it from `/api/timers/active`; local offline start/stop actions are not recorded. A timer with no heartbeat for two minutes appears in an HR review queue; HR records the corrected session duration and reason before closing it.
3. **Single Active Timer Rule**:
   - Enforced at the database/API level: an employee can only have **one** active (`ended_at IS NULL`) time log at a time. Starting a new task automatically prompts or stops the previous one.
4. **Target Time vs. Actual Time**:
   - A task can have multiple time log sessions (if paused/resumed).
   - `total_actual_seconds` includes completed sessions and live elapsed time from any active session at request time.
   - `time_status = total_actual_seconds <= target_minutes * 60 ? 'WITHIN_TIME' : 'EXCEEDED'`.
5. **Auto-Attendance Integration**:
   - Starting the first task timer of the day on the Electron app automatically records the employee's `CHECK_IN` for today (if not already checked in).

6. **Credential and Data Protection**:
   - Web refresh credentials use HttpOnly cookies; access tokens stay in memory. Electron stores refresh credentials using OS-backed encryption.
   - Production startup requires a configured database, a strong JWT secret, and explicit allowed web origins. Demo seed accounts are disabled in production.
   - Employee deactivation and task archival preserve HR and time-tracking history.
   - Password changes, role changes, and deactivation invalidate existing sessions through a per-user auth version.
   - HR-sensitive changes are written to an append-only audit log with actor, request ID, and before/after values.
   - Attendance work dates and regularization times use the company timezone configured in HR Policies.
7. **Isolated Sample Data Mode (Owner Only)**:
   - Owners can load a realistic sample dataset (teams, TLs, employees, projects, tasks, leaves, attendance) flagged with `is_sample = TRUE` (`005_sample_data_flag.sql`).
   - Removing sample data deletes strictly `WHERE is_sample = TRUE`, leaving any manually created employees, teams, projects, or tasks completely intact.

---

## 5. Implementation Phases

- **Phase 1 — Foundation & Docs**: Create `plan.md`, `APIs.md`, `filestructure.md`, `integrated.md`, `render.yaml`, and scaffold `backend/`, `frontend/`, `desktop/`.
- **Phase 2 — Database & Backend API**: PostgreSQL schema, auto-migration + seed script (default HR admin, sample TL & employee), JWT auth, and all REST endpoints.
- **Phase 3 — Unified Role-Based Web Frontend**: Login page + Role-based dashboard shell (HR views, Team Leader views, Employee views).
- **Phase 4 — Electron Desktop Timer App**: Login screen, task selector, background System Tray timer, live elapsed vs. target indicator, start/stop/complete actions.
- **Phase 5 — Verification & Deployment Prep**: API & frontend build checks, Electron syntax/launch checks, Render deployment guide, and `integrated.md` sign-off.

## 6. Security and Release Gates

- Keep `backend/.env.example` as the local configuration template; production requires explicit database URL, 32+ character JWT secret, and exact CORS origins.
- Run `npm run migrate`, then provision the first HR user with `npm run bootstrap:admin` against an empty production users table. Never run the demo seed in production.
- Run backend integration tests only with `TEST_DATABASE_URL` set to a disposable database ending in `_test`.
- Require clean dependency audits, API authorization scenarios, backup/restore verification, and signed Windows installer verification before rollout to employee PCs.
