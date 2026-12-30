const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { scopeForUser } = require('../utils/accessScope');

const router = express.Router();
router.use(authenticate);

router.get('/summary', async (req, res, next) => {
  try {
    const user = req.user;
    const taskScope = scopeForUser(user, 't.assigned_to');
    const userScope = scopeForUser(user, 'u.id');
    const params = taskScope.params;
    const taskFilter = `WHERE ${taskScope.sql}`;
    const userScopeFilter = userScope.sql;

    const taskStats = await db.query(
      `WITH task_totals AS (
         SELECT t.id, t.status, t.target_minutes,
                COALESCE(SUM(tl.duration_seconds)::int, 0) AS actual_seconds
         FROM tasks t
         LEFT JOIN time_logs tl ON tl.task_id = t.id AND tl.ended_at IS NOT NULL
         ${taskFilter} AND t.archived_at IS NULL
         GROUP BY t.id
       )
       SELECT
         COUNT(*)::int AS total_tasks,
         COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed_tasks,
         COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress_tasks,
         COUNT(*) FILTER (WHERE status = 'COMPLETED' AND actual_seconds <= target_minutes * 60)::int AS within_time_tasks,
         COUNT(*) FILTER (WHERE status = 'COMPLETED' AND actual_seconds > target_minutes * 60)::int AS exceeded_tasks
       FROM task_totals`,
      params
    );

    const activeTimersRes = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM time_logs tl
       JOIN users u ON tl.user_id = u.id
       WHERE tl.ended_at IS NULL AND ${userScopeFilter}`,
      params
    );

    const todayAttendanceRes = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM attendance a
       JOIN users u ON a.user_id = u.id
       WHERE a.work_date = (
         SELECT (NOW() AT TIME ZONE company_timezone)::date FROM hr_policies WHERE id = 1
       ) AND ${userScopeFilter}`,
      params
    );

    const pendingLeavesRes = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM leaves l
       JOIN users u ON l.user_id = u.id
       WHERE l.status = 'PENDING' AND ${userScopeFilter}`,
      params
    );

    const employeesRes = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM users u
       WHERE u.is_active = TRUE AND ${userScopeFilter}`,
      params
    );

    res.json({
      summary: {
        ...taskStats.rows[0],
        active_timers: activeTimersRes.rows[0].count,
        today_attendance: todayAttendanceRes.rows[0].count,
        pending_leaves: pendingLeavesRes.rows[0].count,
        total_employees: employeesRes.rows[0].count,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
