const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../utils/audit');
const { getCompanyToday } = require('../utils/companyTime');
const { HEARTBEAT_STALE_AFTER_SECONDS } = require('../utils/timerPolicy');
const { scopeForUser } = require('../utils/accessScope');

const router = express.Router();
router.use(authenticate);

// GET /api/timers/active - Get currently running timer for logged-in user
router.get('/active', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT tl.*, t.title AS task_title, t.target_minutes,
              COALESCE((SELECT SUM(prev.duration_seconds)::int FROM time_logs prev WHERE prev.task_id = t.id AND prev.ended_at IS NOT NULL), 0) AS prior_seconds
       FROM time_logs tl
       JOIN tasks t ON tl.task_id = t.id
       WHERE tl.user_id = $1 AND tl.ended_at IS NULL
       LIMIT 1`,
      [req.user.id]
    );
    res.json({ activeTimer: result.rows[0] || null });
  } catch (err) {
    next(err);
  }
});

// POST /api/timers/start - Start task timer (enforces single active timer + auto-attendance)
router.post('/start', async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const { task_id } = z.object({ task_id: z.number().int().positive() }).parse(req.body);

    await client.query('BEGIN');
    const { workDate } = await getCompanyToday(client);

    // Verify task belongs to user (or user is HR/TL)
    const taskRes = await client.query(`SELECT * FROM tasks WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [task_id]);
    if (taskRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Task not found' });
    }
    const task = taskRes.rows[0];
    if (task.assigned_to !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only start timers on tasks assigned to you' });
    }
    if (task.status === 'COMPLETED') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Cannot start timer on an already completed task' });
    }

    const attendanceRes = await client.query(
      `SELECT check_out FROM attendance WHERE user_id = $1 AND work_date = $2 FOR UPDATE`,
      [req.user.id, workDate]
    );
    if (attendanceRes.rows[0]?.check_out) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Attendance is checked out for today; contact HR to correct it before timing another task' });
    }

    // Check if an active timer already exists
    const activeRes = await client.query(
      `SELECT id, task_id FROM time_logs WHERE user_id = $1 AND ended_at IS NULL`,
      [req.user.id]
    );
    if (activeRes.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'You already have an active timer running. Stop it before starting another.',
        activeTimerId: activeRes.rows[0].id,
      });
    }

    const logRes = await client.query(
      `INSERT INTO time_logs (task_id, user_id, started_at, last_heartbeat)
       VALUES ($1, $2, NOW(), NOW())
       RETURNING *`,
      [task_id, req.user.id]
    );

    if (task.status === 'PENDING') {
      await client.query(`UPDATE tasks SET status = 'IN_PROGRESS', updated_at = NOW() WHERE id = $1`, [task_id]);
    }

    // Auto mark attendance check-in for today if not yet recorded
    await client.query(
      `INSERT INTO attendance (user_id, work_date, check_in, status, source)
       VALUES ($1, $2, NOW(), 'PRESENT', 'DESKTOP_AUTO')
       ON CONFLICT (user_id, work_date) DO NOTHING`,
      [req.user.id, workDate]
    );

    await recordAudit(client, req, {
      action: 'timer.started',
      entityType: 'time_log',
      entityId: logRes.rows[0].id,
      after: logRes.rows[0],
    });

    await client.query('COMMIT');
    res.status(201).json({ timer: logRes.rows[0], task });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

// POST /api/timers/heartbeat - Keep-alive from Electron desktop app
router.post('/heartbeat', async (req, res, next) => {
  try {
    const { time_log_id } = z.object({ time_log_id: z.number().int().positive() }).parse(req.body);
    const result = await db.query(
      `UPDATE time_logs
       SET last_heartbeat = NOW()
       WHERE id = $1 AND user_id = $2 AND ended_at IS NULL
       RETURNING id, last_heartbeat`,
      [time_log_id, req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Active timer not found' });
    }
    res.json({ ok: true, last_heartbeat: result.rows[0].last_heartbeat });
  } catch (err) {
    next(err);
  }
});

// POST /api/timers/stop - Stop active timer and compute server-authoritative duration
router.post('/stop', async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const { time_log_id, mark_completed, notes } = z
      .object({
        time_log_id: z.number().int().positive(),
        mark_completed: z.boolean().optional().default(true),
        notes: z.string().max(5000).optional().nullable(),
      })
      .parse(req.body);

    await client.query('BEGIN');

    const taskLock = await client.query(
      `SELECT t.id, t.status
       FROM tasks t
       JOIN time_logs tl ON tl.task_id = t.id
       WHERE tl.id = $1 AND tl.user_id = $2 AND tl.ended_at IS NULL
       FOR UPDATE OF t`,
      [time_log_id, req.user.id]
    );
    if (taskLock.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active timer not found or already stopped' });
    }
    if (mark_completed && taskLock.rows[0].status === 'COMPLETED') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Task was already completed' });
    }

    const logRes = await client.query(
      `UPDATE time_logs
       SET ended_at = NOW(),
           duration_seconds = GREATEST(0, EXTRACT(EPOCH FROM (NOW() - started_at))::int),
           notes = COALESCE($3, notes)
       WHERE id = $1 AND user_id = $2 AND ended_at IS NULL
       RETURNING *`,
      [time_log_id, req.user.id, notes || null]
    );

    if (logRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active timer not found or already stopped' });
    }

    const stoppedLog = logRes.rows[0];
    await recordAudit(client, req, {
      action: 'timer.stopped',
      entityType: 'time_log',
      entityId: stoppedLog.id,
      before: { id: stoppedLog.id, task_id: stoppedLog.task_id, started_at: stoppedLog.started_at, ended_at: null },
      after: stoppedLog,
      reason: notes || null,
    });

    if (mark_completed) {
      await client.query(
        `UPDATE tasks SET status = 'COMPLETED', completed_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [stoppedLog.task_id]
      );
    }

    // Compute total task time vs target_minutes
    const summaryRes = await client.query(
      `SELECT t.id, t.title, t.target_minutes, t.status,
              COALESCE(SUM(tl.duration_seconds)::int, 0) AS total_actual_seconds
       FROM tasks t
       LEFT JOIN time_logs tl ON tl.task_id = t.id AND tl.ended_at IS NOT NULL
       WHERE t.id = $1
       GROUP BY t.id`,
      [stoppedLog.task_id]
    );
    const taskSummary = summaryRes.rows[0];
    const timeStatus =
      taskSummary.total_actual_seconds <= taskSummary.target_minutes * 60 ? 'WITHIN_TIME' : 'EXCEEDED';

    await client.query('COMMIT');
    res.json({
      timeLog: stoppedLog,
      taskSummary: { ...taskSummary, time_status: timeStatus },
    });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

// GET /api/timers/review - HR queue for timers that stopped sending heartbeats
router.get('/review', requireRole('HR'), async (_req, res, next) => {
  try {
    const result = await db.query(
      `SELECT tl.id, tl.user_id, tl.task_id, tl.started_at, tl.last_heartbeat,
              GREATEST(0, EXTRACT(EPOCH FROM (NOW() - tl.last_heartbeat))::int) AS heartbeat_age_seconds,
              GREATEST(0, EXTRACT(EPOCH FROM (tl.last_heartbeat - tl.started_at))::int) AS suggested_duration_seconds,
              t.title AS task_title, u.name AS employee_name, u.employee_code, u.email AS employee_email
       FROM time_logs tl
       JOIN tasks t ON t.id = tl.task_id
       JOIN users u ON u.id = tl.user_id
       WHERE tl.ended_at IS NULL
         AND tl.last_heartbeat <= NOW() - ($1::int * INTERVAL '1 second')
       ORDER BY tl.last_heartbeat ASC
       LIMIT 200`,
      [HEARTBEAT_STALE_AFTER_SECONDS]
    );
    res.json({ timers: result.rows, stale_after_seconds: HEARTBEAT_STALE_AFTER_SECONDS });
  } catch (err) {
    next(err);
  }
});

// POST /api/timers/review/:id - HR closes a stale session with an explicit duration and reason
router.post('/review/:id', requireRole('HR'), async (req, res, next) => {
  let client;
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid timer id' });
    const data = z.object({
      duration_seconds: z.number().int().min(0).max(31 * 24 * 60 * 60),
      reason: z.string().trim().min(5).max(1000),
    }).parse(req.body);

    client = await db.pool.connect();
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT tl.*, t.title AS task_title, u.name AS employee_name, u.employee_code
       FROM time_logs tl
       JOIN tasks t ON t.id = tl.task_id
       JOIN users u ON u.id = tl.user_id
       WHERE tl.id = $1
       FOR UPDATE OF tl`,
      [id]
    );
    if (!existingRes.rows.length || existingRes.rows[0].ended_at) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active timer not found' });
    }
    const existing = existingRes.rows[0];
    const stillStale = await client.query(
      `SELECT last_heartbeat <= NOW() - ($2::int * INTERVAL '1 second') AS stale
       FROM time_logs WHERE id = $1`,
      [id, HEARTBEAT_STALE_AFTER_SECONDS]
    );
    if (!stillStale.rows[0]?.stale) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Timer heartbeat resumed; refresh the review queue' });
    }

    const updatedRes = await client.query(
      `UPDATE time_logs
       SET ended_at = NOW(),
           duration_seconds = $2,
           notes = CASE WHEN notes IS NULL OR notes = '' THEN $3 ELSE notes || E'\\nHR correction: ' || $3 END,
           reviewed_by = $4,
           reviewed_at = NOW(),
           review_reason = $3
       WHERE id = $1 AND ended_at IS NULL
         AND last_heartbeat <= NOW() - ($5::int * INTERVAL '1 second')
       RETURNING *`,
      [id, data.duration_seconds, data.reason, req.user.id, HEARTBEAT_STALE_AFTER_SECONDS]
    );
    if (!updatedRes.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Timer changed during review; refresh the queue' });
    }
    await recordAudit(client, req, {
      action: 'timer.hr_corrected',
      entityType: 'time_log',
      entityId: id,
      before: existing,
      after: updatedRes.rows[0],
      reason: data.reason,
    });
    await client.query('COMMIT');
    res.json({ timer: updatedRes.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

// GET /api/timers/logs - List time logs (role-scoped)
router.get('/logs', async (req, res, next) => {
  try {
    const scope = scopeForUser(req.user, 'tl.user_id');
    const params = [...scope.params];
    const conditions = [scope.sql];

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT tl.*, t.title AS task_title, t.target_minutes, u.name AS employee_name, u.employee_code
       FROM time_logs tl
       JOIN tasks t ON tl.task_id = t.id
       JOIN users u ON tl.user_id = u.id
       ${where}
       ORDER BY tl.started_at DESC
       LIMIT 200`,
      params
    );
    res.json({ logs: result.rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
