const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../utils/audit');

const router = express.Router();
router.use(authenticate, requireRole('OWNER'));

async function getSampleCounts(client) {
  const [users, teams, projects, tasks, leaves, regularizations, attendance] = await Promise.all([
    client.query(`SELECT COUNT(*)::int AS c FROM users WHERE is_sample = TRUE`),
    client.query(`SELECT COUNT(*)::int AS c FROM teams WHERE is_sample = TRUE`),
    client.query(`SELECT COUNT(*)::int AS c FROM projects WHERE is_sample = TRUE`),
    client.query(`SELECT COUNT(*)::int AS c FROM tasks WHERE is_sample = TRUE`),
    client.query(`SELECT COUNT(*)::int AS c FROM leaves WHERE is_sample = TRUE`),
    client.query(`SELECT COUNT(*)::int AS c FROM attendance_regularizations WHERE is_sample = TRUE`),
    client.query(`SELECT COUNT(*)::int AS c FROM attendance WHERE is_sample = TRUE`),
  ]);
  return {
    users: users.rows[0].c,
    teams: teams.rows[0].c,
    projects: projects.rows[0].c,
    tasks: tasks.rows[0].c,
    leaves: leaves.rows[0].c,
    regularizations: regularizations.rows[0].c,
    attendance: attendance.rows[0].c,
  };
}

router.get('/status', async (_req, res, next) => {
  try {
    const counts = await getSampleCounts(db);
    const loaded = counts.users > 0 || counts.teams > 0 || counts.projects > 0 || counts.tasks > 0;
    res.json({ loaded, counts });
  } catch (err) {
    next(err);
  }
});

router.post('/load', async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [91720465]);

    const existing = await getSampleCounts(client);
    if (existing.users > 0 || existing.teams > 0 || existing.tasks > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Sample data is already loaded' });
    }

    const randomPassword = crypto.randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(randomPassword, 10);

    const sampleTeams = [
      {
        name: 'Sample: Core Engineering',
        description: 'Demo engineering team for testing workflows',
        department: 'Engineering',
        project: 'Sample: Platform v2',
        leader: { code: 'SMP-101', name: 'Sample TL Alex', email: 'sample.tl1@demo.local', designation: 'Engineering Lead' },
        members: [
          { code: 'SMP-102', name: 'Sample Sr. Rohan', email: 'sample.emp1@demo.local', designation: 'Senior Software Engineer' },
          { code: 'SMP-103', name: 'Sample Dev Samira', email: 'sample.emp2@demo.local', designation: 'Software Developer' },
          { code: 'SMP-104', name: 'Sample Intern Diya', email: 'sample.emp3@demo.local', designation: 'Engineering Intern' },
        ],
      },
      {
        name: 'Sample: Product & QA',
        description: 'Demo product and QA team for testing workflows',
        department: 'Product',
        project: 'Sample: QA Automation',
        leader: { code: 'SMP-201', name: 'Sample TL Priya', email: 'sample.tl2@demo.local', designation: 'QA & Product Lead' },
        members: [
          { code: 'SMP-202', name: 'Sample Sr. Siddharth', email: 'sample.emp4@demo.local', designation: 'Senior QA Engineer' },
          { code: 'SMP-203', name: 'Sample QA Karan', email: 'sample.emp5@demo.local', designation: 'QA Analyst' },
          { code: 'SMP-204', name: 'Sample Intern Riya', email: 'sample.emp6@demo.local', designation: 'QA Intern' },
        ],
      },
    ];

    for (const def of sampleTeams) {
      const tlRes = await client.query(
        `INSERT INTO users (employee_code, name, email, password_hash, role, designation, department, manager_id, is_sample)
         VALUES ($1, $2, $3, $4, 'TEAM_LEADER', $5, $6, $7, TRUE)
         RETURNING id`,
        [def.leader.code, def.leader.name, def.leader.email, passwordHash, def.leader.designation, def.department, req.user.id]
      );
      const leaderId = tlRes.rows[0].id;

      const teamRes = await client.query(
        `INSERT INTO teams (name, description, leader_id, is_sample)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id`,
        [def.name, def.description, leaderId]
      );
      const teamId = teamRes.rows[0].id;

      await client.query(`UPDATE users SET team_id = $1 WHERE id = $2`, [teamId, leaderId]);

      const projRes = await client.query(
        `INSERT INTO projects (name, description, team_id, created_by, is_sample)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING id`,
        [def.project, `Sample project for ${def.name}`, teamId, leaderId]
      );
      const projectId = projRes.rows[0].id;

      for (let i = 0; i < def.members.length; i++) {
        const m = def.members[i];
        const empRes = await client.query(
          `INSERT INTO users (employee_code, name, email, password_hash, role, designation, department, team_id, manager_id, is_sample)
           VALUES ($1, $2, $3, $4, 'EMPLOYEE', $5, $6, $7, $8, TRUE)
           RETURNING id`,
          [m.code, m.name, m.email, passwordHash, m.designation, def.department, teamId, leaderId]
        );
        const empId = empRes.rows[0].id;

        // Pending task
        await client.query(
          `INSERT INTO tasks (title, description, assigned_to, assigned_by, team_id, project_id, target_minutes, priority, status, is_sample)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', TRUE)`,
          [
            `${def.project}: Deliverable #${i + 1}`,
            `Sample task assigned to ${m.name}`,
            empId,
            leaderId,
            teamId,
            projectId,
            i === 0 ? 90 : 60,
            i === 0 ? 'HIGH' : 'MEDIUM',
          ]
        );

        // Completed task (mix of WITHIN_TIME and EXCEEDED)
        const actualSecs = i % 2 === 0 ? 42 * 60 : 75 * 60;
        const compRes = await client.query(
          `INSERT INTO tasks (title, description, assigned_to, assigned_by, team_id, project_id, target_minutes, priority, status, completed_at, is_sample)
           VALUES ($1, $2, $3, $4, $5, $6, 60, 'MEDIUM', 'COMPLETED', NOW() - INTERVAL '1 day', TRUE)
           RETURNING id`,
          [`${def.project}: Completed Review #${i + 1}`, `Sample completed work by ${m.name}`, empId, leaderId, teamId, projectId]
        );
        await client.query(
          `INSERT INTO time_logs (task_id, user_id, started_at, last_heartbeat, ended_at, duration_seconds, is_sample)
           VALUES ($1, $2, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + ($3 * INTERVAL '1 second'), $3, TRUE)`,
          [compRes.rows[0].id, empId, actualSecs]
        );

        // Multi-day sample attendance (last 3 days: Present + 1 Missed Checkout)
        for (let d = 1; d <= 3; d++) {
          const missedOut = d === 2 && i === 0;
          await client.query(
            `INSERT INTO attendance (user_id, work_date, check_in, check_out, status, source, is_sample)
             VALUES (
               $1,
               CURRENT_DATE - $2::int,
               (CURRENT_DATE - $2::int) + TIME '10:05:00',
               ${missedOut ? 'NULL' : `(CURRENT_DATE - $2::int) + TIME '19:10:00'`},
               'PRESENT',
               'DESKTOP_AUTO',
               TRUE
             )
             ON CONFLICT (user_id, work_date) DO NOTHING`,
            [empId, d]
          );
        }

        // Sample regularization requests (PENDING for member 0, APPROVED for member 1)
        if (i === 0) {
          await client.query(
            `INSERT INTO attendance_regularizations (user_id, work_date, requested_check_in, requested_check_out, reason, status, is_sample)
             VALUES ($1, CURRENT_DATE - 2, (CURRENT_DATE - 2) + TIME '10:00:00', (CURRENT_DATE - 2) + TIME '19:00:00', 'Sample missed checkout on client call', 'PENDING', TRUE)`,
            [empId]
          );
        } else if (i === 1) {
          await client.query(
            `INSERT INTO attendance_regularizations (user_id, work_date, requested_check_in, requested_check_out, reason, status, reviewed_by, review_note, is_sample)
             VALUES ($1, CURRENT_DATE - 4, (CURRENT_DATE - 4) + TIME '10:00:00', (CURRENT_DATE - 4) + TIME '19:00:00', 'Sample system reboot recovery', 'APPROVED', $2, 'Approved sample request', TRUE)`,
            [empId, leaderId]
          );
        }

        // Sample stale open timer for Timer Review (first member of first team)
        if (i === 0 && def.leader.code === 'SMP-101') {
          const staleTaskRes = await client.query(
            `INSERT INTO tasks (title, description, assigned_to, assigned_by, team_id, project_id, target_minutes, priority, status, is_sample)
             VALUES ($1, 'Sample task with stale heartbeat for Timer Review', $2, $3, $4, $5, 45, 'HIGH', 'IN_PROGRESS', TRUE)
             RETURNING id`,
            [`${def.project}: Stale Timer Review Demo`, empId, leaderId, teamId, projectId]
          );
          await client.query(
            `INSERT INTO time_logs (task_id, user_id, started_at, last_heartbeat, ended_at, duration_seconds, is_sample)
             VALUES ($1, $2, NOW() - INTERVAL '25 minutes', NOW() - INTERVAL '10 minutes', NULL, 0, TRUE)`,
            [staleTaskRes.rows[0].id, empId]
          );
        }

        // Sample leaves (mix of PENDING, APPROVED, REJECTED)
        const leaveStatuses = ['PENDING', 'APPROVED', 'REJECTED'];
        const leaveStatus = leaveStatuses[i % leaveStatuses.length];
        await client.query(
          `INSERT INTO leaves (user_id, leave_type, start_date, end_date, reason, status, reviewed_by, is_sample)
           VALUES ($1, $2, CURRENT_DATE + $3::int, CURRENT_DATE + $4::int, $5, $6, $7, TRUE)`,
          [
            empId,
            i === 1 ? 'SICK' : 'CASUAL',
            i + 2,
            i + 3,
            `Sample ${leaveStatus.toLowerCase()} leave request`,
            leaveStatus,
            leaveStatus === 'PENDING' ? null : leaderId,
          ]
        );
      }
    }

    const counts = await getSampleCounts(client);
    await recordAudit(client, req, {
      action: 'sample_data.loaded',
      entityType: 'system',
      entityId: 'sample_data',
      after: counts,
    });

    await client.query('COMMIT');
    res.status(201).json({ loaded: true, counts });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

router.delete('/', async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [91720465]);

    const beforeCounts = await getSampleCounts(client);

    // Detach any manual rows that might reference a sample team, manager, or project
    await client.query(
      `UPDATE users SET team_id = NULL WHERE is_sample = FALSE AND team_id IN (SELECT id FROM teams WHERE is_sample = TRUE)`
    );
    await client.query(
      `UPDATE users SET manager_id = NULL WHERE is_sample = FALSE AND manager_id IN (SELECT id FROM users WHERE is_sample = TRUE)`
    );
    await client.query(
      `UPDATE teams SET leader_id = NULL WHERE is_sample = FALSE AND leader_id IN (SELECT id FROM users WHERE is_sample = TRUE)`
    );
    await client.query(
      `UPDATE tasks SET project_id = NULL WHERE is_sample = FALSE AND project_id IN (SELECT id FROM projects WHERE is_sample = TRUE)`
    );

    // Delete strictly sample rows in reverse dependency order
    await client.query(`DELETE FROM time_logs WHERE is_sample = TRUE`);
    await client.query(`DELETE FROM attendance_regularizations WHERE is_sample = TRUE`);
    await client.query(`DELETE FROM attendance WHERE is_sample = TRUE`);
    await client.query(`DELETE FROM leaves WHERE is_sample = TRUE`);
    await client.query(`DELETE FROM tasks WHERE is_sample = TRUE`);
    await client.query(`DELETE FROM projects WHERE is_sample = TRUE`);
    await client.query(`DELETE FROM users WHERE is_sample = TRUE`);
    await client.query(`DELETE FROM teams WHERE is_sample = TRUE`);

    await recordAudit(client, req, {
      action: 'sample_data.removed',
      entityType: 'system',
      entityId: 'sample_data',
      before: beforeCounts,
    });

    await client.query('COMMIT');
    res.json({ loaded: false, removed: beforeCounts });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

module.exports = router;
