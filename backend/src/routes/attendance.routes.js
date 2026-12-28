const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);
const calendarDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

router.get('/', async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];

    if (req.user.role === 'EMPLOYEE') {
      params.push(req.user.id);
      conditions.push(`a.user_id = $${params.length}`);
    } else if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      conditions.push(
        `(u.team_id IN (SELECT id FROM teams WHERE leader_id = $${params.length}) OR a.user_id = $${params.length})`
      );
    }

    if (req.query.date) {
      if (!calendarDate(req.query.date)) return res.status(400).json({ error: 'Invalid date; expected YYYY-MM-DD' });
      params.push(req.query.date);
      conditions.push(`a.work_date = $${params.length}`);
    }
    if (req.query.month) {
      if (!/^\d{4}-\d{2}$/.test(req.query.month)) return res.status(400).json({ error: 'Invalid month; expected YYYY-MM' });
      params.push(`${req.query.month}-01`);
      conditions.push(`DATE_TRUNC('month', a.work_date) = DATE_TRUNC('month', $${params.length}::date)`);
    }
    if (req.query.user_id !== undefined) {
      const userId = Number(req.query.user_id);
      if (!Number.isSafeInteger(userId) || userId < 1) return res.status(400).json({ error: 'Invalid user_id' });
      params.push(userId);
      conditions.push(`a.user_id = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT a.*, u.name AS employee_name, u.employee_code, u.department
       FROM attendance a
       JOIN users u ON a.user_id = u.id
       ${where}
       ORDER BY a.work_date DESC, a.check_in DESC
       LIMIT 200`,
      params
    );
    res.json({ attendance: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/check-in', async (req, res, next) => {
  try {
    const result = await db.query(
      `INSERT INTO attendance (user_id, work_date, check_in, status, source)
       VALUES ($1, CURRENT_DATE, NOW(), 'PRESENT', 'WEB')
       ON CONFLICT (user_id, work_date) DO UPDATE
       SET check_in = COALESCE(attendance.check_in, NOW())
       WHERE attendance.check_out IS NULL
       RETURNING *`,
      [req.user.id]
    );
    if (result.rows.length === 0) return res.status(409).json({ error: 'Attendance was already checked out today' });
    res.json({ record: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/check-out', async (req, res, next) => {
  try {
    const result = await db.query(
      `UPDATE attendance
       SET check_out = NOW()
       WHERE user_id = $1 AND work_date = CURRENT_DATE AND check_in IS NOT NULL AND check_out IS NULL
       RETURNING *`,
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(409).json({ error: 'No open attendance record found for today' });
    }
    res.json({ record: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
