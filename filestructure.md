# Project File Structure (`filestructure.md`)

> **Living Document**: Update this tree whenever new modules, routes, or pages are added.

```text
HRMS/
├── plan.md                         # Master project plan, stack, and architecture
├── APIs.md                         # REST API contract across Web & Electron
├── filestructure.md                # This file structure map
├── integrated.md                   # Living integration & verification checklist
├── render.yaml                     # Render Blueprint (PostgreSQL + Backend + Frontend)
│
├── backend/                        # Node.js + Express + PostgreSQL API
│   ├── package.json
│   ├── .env.example
│   └── src/
│       ├── index.js                # Express app entry point & healthcheck
│       ├── config/
│       │   ├── db.js               # PostgreSQL connection pool
│       │   └── env.js              # Environment variable loader & defaults
│       ├── db/
│       │   ├── migrations/
│       │   │   ├── 002_audit_and_timezone.sql
│       │   │   ├── 003_timer_review.sql
│       │   │   ├── 004_owner_and_reporting_hierarchy.sql
│       │   │   └── 005_sample_data_flag.sql
│       │   ├── schema.sql          # Relational PostgreSQL tables & indexes
│       │   ├── migrate.js          # Idempotent schema + migration runner
│       │   ├── bootstrap-owner.js  # Safe initial Owner creation/promotion
│       │   └── seed.js             # Local dev sample data seeder
│       ├── middleware/
│       │   ├── auth.js             # JWT verification & role guard (`requireRole`)
│       │   └── errorHandler.js     # Centralized JSON error handler
│       └── routes/
│           ├── auth.routes.js
│           ├── employees.routes.js
│           ├── teams.routes.js
│           ├── projects.routes.js
│           ├── tasks.routes.js
│           ├── timers.routes.js
│           ├── leaves.routes.js
│           ├── attendance.routes.js
│           ├── regularizations.routes.js
│           ├── policies.routes.js
│           ├── sampleData.routes.js
│           └── reports.routes.js
│
├── frontend/                       # Unified Role-Based React Web Portal (Vite + Tailwind)
│   ├── package.json
│   ├── index.html
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── .env.example
│   └── src/
│       ├── main.jsx
│       ├── App.jsx                 # Role-aware router
│       ├── index.css
│       ├── api/
│       │   └── client.js           # Axios instance with JWT interceptor
│       ├── context/
│       │   └── AuthContext.jsx     # Auth state & role helpers
│       ├── components/
│       │   ├── ConfirmModal.jsx    # Custom confirmation dialog
│       │   ├── Layout.jsx          # Role-based sidebar + topbar
│       │   ├── Pagination.jsx      # Server-backed page navigator
│       │   ├── StatCard.jsx
│       │   └── StatusBadge.jsx
│       └── pages/
│           ├── LoginPage.jsx
│           ├── SsoPage.jsx         # Exchanges 60s desktop handoff code for Web session
│           ├── DashboardPage.jsx   # Role-aware overview (HR / TL / Employee)
│           ├── EmployeesPage.jsx   # HR onboarding, edit, delete
│           ├── TeamsPage.jsx       # HR & TL team management
│           ├── TasksPage.jsx       # Assign tasks, extend/reduce target time, view progress
│           ├── LeavesPage.jsx      # Apply & approve/reject leaves
│           ├── AttendancePage.jsx  # Monthly calendar, shift details & regularizations
│           └── PoliciesPage.jsx    # HR leave & regularization policy configuration
│
└── desktop/                        # Electron Background Task Timer App (40 PCs)
    ├── package.json
    ├── main.js                     # Electron Main process, System Tray, background lifecycle
    ├── preload.js                  # Secure IPC bridge to renderer
    └── renderer/
        ├── index.html              # Login & Task Timer UI
        ├── styles.css
        └── app.js                  # API sync, live elapsed/target countdown, heartbeat
```

## Security and release additions

- `backend/.env.example` — development values and a dedicated `hrms_test` URL template.
- `backend/src/db/bootstrap-admin.js` — one-time first HR account bootstrap for an empty users table.
- `backend/src/middleware/rateLimit.js` — login throttling.
- `backend/src/db/migrations/` — numbered SQL changes tracked in `schema_migrations` and applied under a PostgreSQL advisory lock.
- `backend/src/utils/audit.js` and `backend/src/routes/audit.routes.js` — transactional audit writer and HR-only audit endpoint.
- `backend/src/utils/companyTime.js` — company timezone validation and work-date helpers.
- `frontend/src/pages/AuditPage.jsx` — HR-only audit log viewer.
- `frontend/src/pages/TimerReviewPage.jsx` — HR queue for stale timers and explicit duration corrections.
- `backend/tests/setup.js` — safe schema and demo fixture setup for a dedicated `_test` database.
- `production-readiness-review.md` — findings, remediation status, and remaining release gates.
