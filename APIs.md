# API Contract (`APIs.md`)

> **Living Document**: Update this file whenever an endpoint, payload, or status code is added or modified.

**Base URL**:
- Local Dev: `http://localhost:5000/api`
- Production (Render): `https://<your-backend-service>.onrender.com/api`

**Authentication**:
Protected routes require:
```http
Authorization: Bearer <jwt_token>
```

**Standard Error Response**:
```json
{
  "error": "Human readable error message",
  "details": []
}
```

Login is throttled per source address and normalized email. Web refresh credentials use a Secure, HttpOnly, SameSite cookie in production; access tokens are short-lived and held in browser memory. Desktop refresh credentials are returned only to the Electron client, which stores them through the OS credential encryption service.

---

## 1. Auth (`/api/auth`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Login with `{ email, password, client_type?: "web" | "desktop" }`. Web refresh token is an HttpOnly cookie; desktop receives a refresh token for OS-backed storage. |
| `POST` | `/api/auth/refresh` | Public | Rotate refresh token. Web sends `{ client_type: "web" }` and uses the HttpOnly cookie; desktop sends `{ client_type: "desktop", refreshToken }`. |
| `POST` | `/api/auth/logout` | Public | Revoke the web cookie or desktop `{ refreshToken }`. |
| `POST` | `/api/auth/desktop-handoff` | Authenticated | Issue a 60-second single-use `code` for opening the Web Portal from the Electron Desktop App. |
| `POST` | `/api/auth/exchange-handoff` | Public | Exchange `{ code }` for a Web HttpOnly refresh cookie + `{ accessToken, user }`. |
| `GET` | `/api/auth/me` | Authenticated | Returns current logged-in user profile & team info. |
| `POST` | `/api/auth/change-password` | Authenticated | Change own password `{ currentPassword, newPassword }` (12+ chars, max 72 UTF-8 bytes) and revoke active refresh tokens. |

---

## 2. Employees (`/api/employees`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/employees` | `HR`, `TEAM_LEADER` | HR sees all employees; TL sees only their team members. Supports `?role=&team_id=&active=&page=&limit=`. |
| `POST` | `/api/employees` | `HR` | Onboard new employee `{ name, email, password (12+ chars, max 72 UTF-8 bytes), role, designation, department, team_id }`. |
| `PATCH` | `/api/employees/:id` | `HR` | Update employee details, role, team, or `is_active` status. |
| `DELETE` | `/api/employees/:id` | `HR` | Deactivate employee; history is retained and refresh tokens are revoked. Active timers must be stopped first. |

---

## 3. Teams (`/api/teams`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/teams` | `HR`, `TEAM_LEADER` | List teams with leader info and member counts. |
| `POST` | `/api/teams` | `HR` | Create a team `{ name, description, leader_id }`. |
| `PATCH` | `/api/teams/:id` | `HR` | Update team name, description, or `leader_id`. |
| `POST` | `/api/teams/:id/members` | `HR`, `TEAM_LEADER` | Assign an active employee `{ user_id }`. A team leader can add an unassigned employee only to their own team; HR handles transfers. |
| `DELETE` | `/api/teams/:id/members/:userId` | `HR`, `TEAM_LEADER` | Remove an employee from the leader’s own team or any team as HR. |

---

## 4. Tasks (`/api/tasks`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/tasks` | Authenticated | `HR`: all tasks; `TEAM_LEADER`: team tasks; `EMPLOYEE`: own assigned tasks. Supports `?status=&assigned_to=&project_id=&mine=true&page=&limit=`. |
| `POST` | `/api/tasks` | `HR`, `TEAM_LEADER` | Assign task to an active employee `{ title, description, assigned_to, project_id?, target_minutes, priority, due_date }`. TLs can assign only within their team. |
| `PATCH` | `/api/tasks/:id` | `HR`, `TEAM_LEADER` | Update task, **extend/reduce `target_minutes`**, reassign within the permitted team, or make a valid state transition. Active timers block reassignment/completion; completed tasks cannot be reopened. |
| `DELETE` | `/api/tasks/:id` | `HR`, `TEAM_LEADER` | Archive task and retain history (TLs restricted to own team); active timers must be stopped first. |

**Task Computed Fields**:
- `actual_seconds`: Total tracked seconds across all sessions, including live elapsed time for an active timer at the time of the request.
- `time_status`: `"WITHIN_TIME"` if `actual_seconds <= target_minutes * 60`, else `"EXCEEDED"`.

---

## 5. Timers & Time Logs (`/api/timers`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/timers/active` | Authenticated | Get currently running timer for the logged-in user (or `null`). |
| `POST` | `/api/timers/start` | Authenticated | Start timer for `{ task_id }`. Only the task assignee can start it; fails if another timer is active or task is `COMPLETED`. Auto-marks daily attendance `CHECK_IN` only if not yet checked in today. |
| `POST` | `/api/timers/heartbeat` | Authenticated | Update `last_heartbeat` for `{ time_log_id }`. |
| `POST` | `/api/timers/stop` | Authenticated | Stop active timer `{ time_log_id, mark_completed?: boolean, notes?: string }`. Computes `duration_seconds` on server. |
| `GET` | `/api/timers/logs` | Authenticated | List time logs (`EMPLOYEE`: own; `TEAM_LEADER`: team; `HR`: all). |

---

## 6. Leaves (`/api/leaves`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/leaves` | Authenticated | `EMPLOYEE`: own leaves; `TEAM_LEADER`: team leaves; `HR`: all leaves. Supports `?page=&limit=` and returns annual leave `quotas`. |
| `POST` | `/api/leaves` | Authenticated | Apply for leave `{ leave_type, start_date, end_date, reason }` (enforces annual `hr_policies` quota for `CASUAL`, `SICK`, `EARNED`). |
| `PATCH` | `/api/leaves/:id` | `HR`, `TEAM_LEADER` | Approve or reject `{ status: "APPROVED" | "REJECTED", review_note }`. Self-approval is blocked; TLs restricted to own team. |

---

## 7. Attendance (`/api/attendance`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/attendance` | Authenticated | Attendance records (`EMPLOYEE`: own; `TEAM_LEADER`: team; `HR`: all). Supports `?date=&month=&user_id=`. |
| `POST` | `/api/attendance/check-in` | Authenticated | Manual check-in for today. |
| `POST` | `/api/attendance/check-out` | Authenticated | Manual check-out for today. |

---

## 8. Projects (`/api/projects`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/projects` | Authenticated | List projects (role-scoped by team) with task counts. |
| `POST` | `/api/projects` | `HR`, `TEAM_LEADER` | Create project `{ name, description, team_id? }`. |
| `PATCH` | `/api/projects/:id` | `HR`, `TEAM_LEADER` | Update project name, description, or status (`ACTIVE` \| `ARCHIVED`). |

---

## 9. HR Policies (`/api/policies`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/policies` | Authenticated | Get company leave quotas, monthly regularization limit, and shift timings. |
| `PATCH` | `/api/policies` | `HR` | Update company leave quotas, `regularizations_per_month`, and shift schedule. |

---

## 10. Attendance Regularizations (`/api/regularizations`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/regularizations` | Authenticated | List regularization requests + current user's monthly quota usage. |
| `POST` | `/api/regularizations` | Authenticated | Apply for regularization `{ work_date, requested_check_in, requested_check_out, reason }` (enforces monthly limit). |
| `PATCH` | `/api/regularizations/:id` | `HR`, `TEAM_LEADER` | Approve or reject `{ status: "APPROVED" \| "REJECTED", review_note }`. Approval updates `attendance` atomically. |

---

## 11. Reports / Dashboard (`/api/reports`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reports/summary` | Authenticated | Role-specific KPIs (total employees, active timers, tasks within time vs exceeded, pending leaves, today's attendance). |

## 9. Health and bootstrap

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health/ready` | Public | Database-backed readiness check for Render; returns 503 when PostgreSQL is unavailable. |

Create the first HR account with `npm run bootstrap:admin` after migrations. It requires `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD`, and refuses to run unless the users table is empty. Remove those environment values after bootstrap.
