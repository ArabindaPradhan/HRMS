const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

function parseId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const params = [];
    let where = '';
    if (req.user.role === 'EMPLOYEE') {
      params.push(req.user.id);
      where = `WHERE r.user_id = $1`;
    } else if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      where = `WHERE u.team_id IN (SELECT id FROM teams WHERE leader_id = $1) OR r.user_id = $1`;
    }

    const countRes = await db.query(
      `SELECT COUNT(*)::int AS total FROM attendance_regularizations r JOIN users u ON r.user_id = u.id ${where}`,
      params
    );
    const total = countRes.rows[0].total;

    const listParams = [...params, limit, offset];
    const result = await db.query(
      `SELECT r.*, u.name AS employee_name, u.employee_code, rv.name AS reviewed_by_name
       FROM attendance_regularizations r
       JOIN users u ON r.user_id = u.id
       LEFT JOIN users rv ON r.reviewed_by = rv.id
       ${where}
       ORDER BY r.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const policyRes = await db.query(`SELECT regularizations_per_month FROM hr_policies WHERE id = 1`);
    const monthlyLimit = policyRes.rows[0]?.regularizations_per_month ?? 3;
    const usedRes = await db.query(
      `SELECT COUNT(*)::int AS used
       FROM attendance_regularizations
       WHERE user_id = $1
         AND status IN ('PENDING', 'APPROVED')
         AND DATE_TRUNC('month', work_date) = DATE_TRUNC('month', CURRENT_DATE)`,
      [req.user.id]
    );

    res.json({
      regularizations: result.rows,
      quota: {
        limit: monthlyLimit,
        used: usedRes.rows[0].used,
        remaining: Math.max(0, monthlyLimit - usedRes.rows[0].used),
      },
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    next(err);
  }
});

const applySchema = z.object({
  work_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  requested_check_in: z.string().regex(/^\d{2}:\d{2}$/),
  requested_check_out: z.string().regex(/^\d{2}:\d{2}$/),
  reason: z.string().trim().min(3).max(500),
});

router.post('/', async (req, res, next) => {
  try {
    const data = applySchema.parse(req.body);
    if (data.requested_check_out <= data.requested_check_in) {
      return res.status(400).json({ error: 'Check-out time must be after check-in time' });
    }

    const policyRes = await db.query(`SELECT regularizations_per_month FROM hr_policies WHERE id = 1`);
    const monthlyLimit = policyRes.rows[0]?.regularizations_per_month ?? 3;

    const usedRes = await db.query(
      `SELECT COUNT(*)::int AS used
       FROM attendance_regularizations
       WHERE user_id = $1
         AND status IN ('PENDING', 'APPROVED')
         AND DATE_TRUNC('month', work_date) = DATE_TRUNC('month', $2::date)`,
      [req.user.id, data.work_date]
    );

    if (usedRes.rows[0].used >= monthlyLimit) {
      return res.status(400).json({
        error: `Monthly regularization limit (${monthlyLimit}) reached for this month.`,
      });
    }

    const checkInIso = `${data.work_date}T${data.requested_check_in}:00`;
    const checkOutIso = `${data.work_date}T${data.requested_check_out}:00`;

    const result = await db.query(
      `INSERT INTO attendance_regularizations (user_id, work_date, requested_check_in, requested_check_out, reason)
       VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5)
       RETURNING *`,
      [req.user.id, data.work_date, checkInIso, checkOutIso, data.reason]
    );
    res.status(201).json({ regularization: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid regularization ID' });
    const data = z
      .object({ status: z.enum(['APPROVED', 'REJECTED']), review_note: z.string().trim().max(500).optional().nullable() })
      .parse(req.body);

    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT r.*, u.team_id
       FROM attendance_regularizations r
       JOIN users u ON r.user_id = u.id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [id]
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Regularization request not found' });
    }
    const existing = existingRes.rows[0];
    if (existing.user_id === req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot review your own regularization request' });
    }
    if (existing.status !== 'PENDING') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Regularization request has already been reviewed' });
    }
    if (req.user.role === 'TEAM_LEADER') {
      const owns = await client.query(`SELECT 1 FROM teams WHERE id = $1 AND leader_id = $2`, [existing.team_id, req.user.id]);
      if (owns.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Team Leaders can only review regularizations for their own team' });
      }
    }

    const updatedRes = await client.query(
      `UPDATE attendance_regularizations
       SET status = $1, review_note = $2, reviewed_by = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [data.status, data.review_note || null, req.user.id, id]
    );

    if (data.status === 'APPROVED') {
      await client.query(
        `INSERT INTO attendance (user_id, work_date, check_in, check_out, status, source)
         VALUES ($1, $2, $3, $4, 'PRESENT', 'WEB')
         ON CONFLICT (user_id, work_date) DO UPDATE
           SET check_in = EXCLUDED.check_in,
               check_out = EXCLUDED.check_out,
               status = 'PRESENT'`,
        [existing.user_id, existing.work_date, existing.requested_check_in, existing.requested_check_out]
      );
    }

    await client.query('COMMIT');
    res.json({ regularization: updatedRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;
