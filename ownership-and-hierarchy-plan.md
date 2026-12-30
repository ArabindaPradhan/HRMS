# Ownership, Access Roles, and Organization Hierarchy

**Status:** Implementation plan and starting design  
**Updated:** 2026-12-30

## Goal

Make account ownership and company reporting lines work like a real organization. The first account is an Owner. The Owner can onboard people, assign app access roles, set reporting relationships, and manage company data. Every signed-in user can view the active company hierarchy.

## Design principles

1. **App access and job hierarchy are separate.** `role` continues to describe permissions. `designation` remains the person's displayed job title. A new `manager_id` records who the person reports to.
2. **Owner is the highest authority.** OWNER has company-wide access and bypasses normal HR, manager, and team restrictions. Existing routes that grant HR permissions also grant Owner access. Owner can assign any supported role and reporting line.
3. **Keep one recovery path.** The system must retain at least one active Owner. An Owner can make another Owner before changing or deactivating their own account. This prevents a company-wide admin lockout.
4. **Use a safe first-owner setup.** New empty databases can bootstrap the first Owner. An existing installation can promote one verified active HR account when no Owner exists. Migration does not silently promote an arbitrary HR account.
5. **The org chart is visible to signed-in users.** It includes active employees and their name, title, department, and team. It excludes email, credentials, leave/attendance data, and other private records.
6. **Hierarchy changes cannot make cycles.** A person cannot report to themselves or to one of their own descendants.

## Access roles

| Access role | Company visibility | Main permissions |
| --- | --- | --- |
| `OWNER` | All active and inactive records | Full company administration, role assignment, organization hierarchy, teams, tasks, attendance, leaves, policy, audit, and timer correction |
| `HR` | Company-wide | Employee profile and onboarding, teams, attendance, leave and regularization reviews, policies, audit, and stale timer review; cannot grant Owner access |
| `MANAGER` | Self plus direct and indirect reports | View/manage reports' tasks, review their leave and attendance regularizations, and view team/work reports; cannot edit company policies or grant roles |
| `JUNIOR_MANAGER` | Self plus direct and indirect reports | Same report-scoped work actions as Manager, with role assignment and company administration reserved for Owner/HR |
| `TEAM_LEADER` | Self plus members of led teams | Existing team-scoped employee, task, leave, attendance, and timer workflows |
| `EMPLOYEE` | Self | Own profile, tasks, time, attendance, and leave requests |

The org reporting line is independent of app access. For example, an HR employee or Team Leader can report to a Manager without losing their HR or Team Leader permissions.

## Onboarding and role changes

- `bootstrap:owner` creates the first Owner on an empty database.
- If the existing database has users but no Owner, the same controlled command can promote a specified active HR account after verifying that account's current password.
- Owner can create or promote any supported role and set `manager_id` and `team_id`.
- HR can onboard ordinary employees and maintain their profile fields. HR cannot grant or remove Owner access.
- Manager, Junior Manager, Team Leader, and Employee cannot change another person's access role.
- Role changes and reporting-line changes increment auth version and write audit events. A password change or removal of access ends existing sessions.
- Account deactivation remains soft deletion. Employee, task, time, leave, and attendance history remains linked.

## Reporting-line and data scopes

- `manager_id` is nullable for the top of the org chart and any intentionally unassigned person.
- Owner and HR can change any reporting relationship.
- Manager and Junior Manager scope is calculated recursively from active reporting lines. A manager sees their own account and all descendants.
- A Manager can manage a descendant Manager. A Junior Manager can manage descendants except users with Owner, HR, Manager, or Junior Manager access.
- Existing Team Leader scope continues to come from team membership and team leadership; reporting lines do not widen Team Leader access.
- Employee list, task list, leave review, attendance, regularizations, timers, and summary reports must all apply the same role scope. Query filters must never widen the caller's allowed scope.
- `/api/organization/hierarchy` returns a safe, company-wide tree to any authenticated user.

## Implementation phases

### Phase 1 — Schema and first Owner

- Add `OWNER`, `MANAGER`, and `JUNIOR_MANAGER` to the role constraint.
- Add `users.manager_id` with a self-reference and index.
- Add cycle-safe hierarchy validation helpers.
- Add the first-Owner bootstrap command for empty and existing installations.
- Preserve all existing HR accounts and data during migration.

### Phase 2 — API permission model

- Make Owner a first-class global authority in route authorization and explicit role branches.
- Enforce role-grant rules and the last-active-Owner invariant.
- Add the authenticated organization-tree API.
- Add recursive report-scope helpers and apply them to people, tasks, leave, attendance, regularizations, timers, projects, and reports.
- Audit access-role and reporting-line changes.

### Phase 3 — Web portal

- Add Manager and Junior Manager views and navigation.
- Add a company org-chart page visible to all signed-in users.
- Give Owner the full administration UI, including role and reporting-line assignment.
- Keep HR and Team Leader screens scoped to their permissions.

### Phase 4 — Data migration and regression coverage

- Validate migration from the current schema without deleting or silently promoting users.
- Exercise Owner, HR, Manager, Junior Manager, Team Leader, and Employee authorization paths.
- Test hierarchy cycles, role transitions, last-Owner protection, deactivation, and existing session invalidation.
- Confirm every org-chart response excludes private employee data.

## Compatibility and deployment

- Existing role values remain valid; existing HR users stay HR unless explicitly promoted.
- The existing password, audit, company-timezone, and timer-review migrations remain intact.
- New migrations must run on an isolated `_test` database first. Existing deployed data should be backed up before applying role and hierarchy migrations.
- Update `APIs.md`, `plan.md`, and `integrated.md` as each phase lands.

## Out of scope for this change

- Payroll, compensation, benefits, email invitations, and legal retention rules.
- Automatically changing a person's job title based on access role.
- Replacing Teams or manager reporting lines with each other; they remain separate structures.
