const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');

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
      `SELECT check_out FROM attendance WHERE user_id = $1 AND work_date = CURRENT_DATE FOR UPDATE`,
      [req.user.id]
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
       VALUES ($1, CURRENT_DATE, NOW(), 'PRESENT', 'DESKTOP_AUTO')
       ON CONFLICT (user_id, work_date) DO NOTHING`,
      [req.user.id]
    );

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

// GET /api/timers/logs - List time logs (role-scoped)
router.get('/logs', async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];

    if (req.user.role === 'EMPLOYEE') {
      params.push(req.user.id);
      conditions.push(`tl.user_id = $${params.length}`);
    } else if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      conditions.push(
        `(u.team_id IN (SELECT id FROM teams WHERE leader_id = $${params.length}) OR tl.user_id = $${params.length})`
      );
    }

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
