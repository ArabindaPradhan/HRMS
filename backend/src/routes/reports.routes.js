const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

router.get('/summary', async (req, res, next) => {
  try {
    const user = req.user;
    let taskFilter = '';
    let userScopeFilter = '';
    const params = [];

    if (user.role === 'EMPLOYEE') {
      params.push(user.id);
      taskFilter = `WHERE t.assigned_to = $1`;
      userScopeFilter = `u.id = $1`;
    } else if (user.role === 'TEAM_LEADER') {
      params.push(user.id);
      taskFilter = `WHERE (t.team_id IN (SELECT id FROM teams WHERE leader_id = $1) OR t.assigned_to = $1)`;
      userScopeFilter = `(u.team_id IN (SELECT id FROM teams WHERE leader_id = $1) OR u.id = $1)`;
    }

    const taskStats = await db.query(
      `WITH task_totals AS (
         SELECT t.id, t.status, t.target_minutes,
                COALESCE(SUM(tl.duration_seconds)::int, 0) AS actual_seconds
         FROM tasks t
         LEFT JOIN time_logs tl ON tl.task_id = t.id AND tl.ended_at IS NOT NULL
         ${taskFilter ? `${taskFilter} AND` : 'WHERE'} t.archived_at IS NULL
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
       WHERE tl.ended_at IS NULL ${userScopeFilter ? `AND ${userScopeFilter}` : ''}`,
      params
    );

    const todayAttendanceRes = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM attendance a
       JOIN users u ON a.user_id = u.id
       WHERE a.work_date = CURRENT_DATE ${userScopeFilter ? `AND ${userScopeFilter}` : ''}`,
      params
    );

    const pendingLeavesRes = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM leaves l
       JOIN users u ON l.user_id = u.id
       WHERE l.status = 'PENDING' ${userScopeFilter ? `AND ${userScopeFilter}` : ''}`,
      params
    );

    const employeesRes = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM users u
       WHERE u.is_active = TRUE ${userScopeFilter ? `AND ${userScopeFilter}` : ''}`,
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
