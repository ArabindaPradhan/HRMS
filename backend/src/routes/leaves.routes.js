const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const params = [];
    let where = '';

    if (req.user.role === 'EMPLOYEE') {
      params.push(req.user.id);
      where = `WHERE l.user_id = $1`;
    } else if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      where = `WHERE u.team_id IN (SELECT id FROM teams WHERE leader_id = $1) OR l.user_id = $1`;
    }

    const countRes = await db.query(
      `SELECT COUNT(*)::int AS total FROM leaves l JOIN users u ON l.user_id = u.id ${where}`,
      params
    );
    const total = countRes.rows[0].total;

    const listParams = [...params, limit, offset];
    const result = await db.query(
      `SELECT l.*, u.name AS employee_name, u.employee_code, r.name AS reviewed_by_name
       FROM leaves l
       JOIN users u ON l.user_id = u.id
       LEFT JOIN users r ON l.reviewed_by = r.id
       ${where}
       ORDER BY l.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const policyRes = await db.query(
      `SELECT casual_leaves_per_year, sick_leaves_per_year, earned_leaves_per_year FROM hr_policies WHERE id = 1`
    );
    const policy = policyRes.rows[0] || { casual_leaves_per_year: 12, sick_leaves_per_year: 8, earned_leaves_per_year: 15 };
    const usedRes = await db.query(
      `SELECT leave_type,
              COALESCE(SUM((end_date - start_date) + 1), 0)::int AS days_used
       FROM leaves
       WHERE user_id = $1
         AND status IN ('PENDING', 'APPROVED')
         AND EXTRACT(YEAR FROM start_date) = EXTRACT(YEAR FROM CURRENT_DATE)
       GROUP BY leave_type`,
      [req.user.id]
    );
    const usedMap = Object.fromEntries(usedRes.rows.map((r) => [r.leave_type, r.days_used]));

    res.json({
      leaves: result.rows,
      quotas: {
        CASUAL: { limit: policy.casual_leaves_per_year, used: usedMap.CASUAL || 0 },
        SICK: { limit: policy.sick_leaves_per_year, used: usedMap.SICK || 0 },
        EARNED: { limit: policy.earned_leaves_per_year, used: usedMap.EARNED || 0 },
      },
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    next(err);
  }
});

const leaveDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');

const applyLeaveSchema = z.object({
  leave_type: z.enum(['SICK', 'CASUAL', 'EARNED', 'UNPAID']),
  start_date: leaveDate,
  end_date: leaveDate,
  reason: z.string().trim().min(3).max(1000),
}).refine((value) => value.end_date >= value.start_date, {
  path: ['end_date'],
  message: 'End date must be on or after start date',
});

router.post('/', async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const data = applyLeaveSchema.parse(req.body);
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [req.user.id]);
    const overlap = await client.query(
      `SELECT 1 FROM leaves WHERE user_id = $1 AND status <> 'REJECTED'
       AND start_date <= $3::date AND end_date >= $2::date LIMIT 1`,
      [req.user.id, data.start_date, data.end_date]
    );
    if (overlap.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Leave dates overlap an existing request' });
    }

    // Enforce HR annual leave quota for CASUAL / SICK / EARNED
    if (['CASUAL', 'SICK', 'EARNED'].includes(data.leave_type)) {
      const policyRes = await client.query(
        `SELECT casual_leaves_per_year, sick_leaves_per_year, earned_leaves_per_year FROM hr_policies WHERE id = 1`
      );
      const policy = policyRes.rows[0] || { casual_leaves_per_year: 12, sick_leaves_per_year: 8, earned_leaves_per_year: 15 };
      const limitMap = {
        CASUAL: policy.casual_leaves_per_year,
        SICK: policy.sick_leaves_per_year,
        EARNED: policy.earned_leaves_per_year,
      };
      const requestedDays = Math.floor((new Date(`${data.end_date}T00:00:00Z`) - new Date(`${data.start_date}T00:00:00Z`)) / 86400000) + 1;
      const usedRes = await client.query(
        `SELECT COALESCE(SUM((end_date - start_date) + 1), 0)::int AS days_used
         FROM leaves
         WHERE user_id = $1
           AND leave_type = $2
           AND status IN ('PENDING', 'APPROVED')
           AND EXTRACT(YEAR FROM start_date) = EXTRACT(YEAR FROM $3::date)`,
        [req.user.id, data.leave_type, data.start_date]
      );
      const allowed = limitMap[data.leave_type];
      const alreadyUsed = usedRes.rows[0].days_used;
      if (alreadyUsed + requestedDays > allowed) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `${data.leave_type} leave quota exceeded (${alreadyUsed} used + ${requestedDays} requested > ${allowed} allowed per year).`,
        });
      }
    }
    const result = await client.query(
      `INSERT INTO leaves (user_id, leave_type, start_date, end_date, reason)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.user.id, data.leave_type, data.start_date, data.end_date, data.reason]
    );
    await client.query('COMMIT');
    res.status(201).json({ leave: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

const reviewLeaveSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  review_note: z.string().optional().nullable(),
});

router.patch('/:id', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = reviewLeaveSchema.parse(req.body);

    const existingRes = await db.query(
      `SELECT l.*, u.team_id
       FROM leaves l
       JOIN users u ON l.user_id = u.id
       WHERE l.id = $1`,
      [id]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Leave request not found' });
    }
    const leave = existingRes.rows[0];

    if (leave.user_id === req.user.id) {
      return res.status(403).json({ error: 'You cannot approve or reject your own leave request' });
    }

    if (req.user.role === 'TEAM_LEADER') {
      const teamRes = await db.query(`SELECT 1 FROM teams WHERE id = $1 AND leader_id = $2`, [
        leave.team_id,
        req.user.id,
      ]);
      if (teamRes.rows.length === 0) {
        return res.status(403).json({ error: 'Team Leaders can only review leaves for their own team members' });
      }
    }

    const result = await db.query(
      `UPDATE leaves
       SET status = $1, review_note = $2, reviewed_by = $3, updated_at = NOW()
       WHERE id = $4 AND status = 'PENDING'
       RETURNING *`,
      [data.status, data.review_note || null, req.user.id, id]
    );
    if (result.rows.length === 0) return res.status(409).json({ error: 'Only pending leave requests can be reviewed' });
    res.json({ leave: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
