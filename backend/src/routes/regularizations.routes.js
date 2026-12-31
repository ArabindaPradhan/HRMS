const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../utils/audit');
const { getCompanyToday } = require('../utils/companyTime');
const { scopeForUser, canAccessUser } = require('../utils/accessScope');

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

    const { status, search, sortBy, sortDir } = req.query;
    const scope = scopeForUser(req.user, 'r.user_id');
    const params = [...scope.params];
    const conditions = [scope.sql];
    if (status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
      params.push(status);
      conditions.push(`r.status = $${params.length}`);
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(`(u.name ILIKE $${params.length} OR r.reason ILIKE $${params.length})`);
    }
    const where = `WHERE ${conditions.join(' AND ')}`;

    const SORT_MAP = {
      work_date: 'r.work_date',
      employee_name: 'u.name',
      status: 'r.status',
      created_at: 'r.created_at',
    };
    const sortCol = SORT_MAP[sortBy] || 'r.created_at';
    const dir = String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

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
       ORDER BY ${sortCol} ${dir}, r.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const policyRes = await db.query(`SELECT regularizations_per_month FROM hr_policies WHERE id = 1`);
    const monthlyLimit = policyRes.rows[0]?.regularizations_per_month ?? 3;
    const { workDate } = await getCompanyToday(db);
    const usedRes = await db.query(
      `SELECT COUNT(*)::int AS used
       FROM attendance_regularizations
       WHERE user_id = $1
         AND status IN ('PENDING', 'APPROVED')
         AND DATE_TRUNC('month', work_date) = DATE_TRUNC('month', $2::date)`,
      [req.user.id, workDate]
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

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.getUTCFullYear() > 0 && date.toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');
const localTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Time must be a valid HH:mm value');

const applySchema = z.object({
  work_date: calendarDate,
  requested_check_in: localTime,
  requested_check_out: localTime,
  reason: z.string().trim().min(3).max(500),
});

router.post('/', async (req, res, next) => {
  let client;
  try {
    const data = applySchema.parse(req.body);
    if (data.requested_check_out <= data.requested_check_in) {
      return res.status(400).json({ error: 'Check-out time must be after check-in time' });
    }

    client = await db.pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [81720462, req.user.id]);
    const policyRes = await client.query(`SELECT regularizations_per_month, company_timezone FROM hr_policies WHERE id = 1`);
    const monthlyLimit = policyRes.rows[0]?.regularizations_per_month ?? 3;

    const usedRes = await client.query(
      `SELECT COUNT(*)::int AS used
       FROM attendance_regularizations
       WHERE user_id = $1
         AND status IN ('PENDING', 'APPROVED')
         AND DATE_TRUNC('month', work_date) = DATE_TRUNC('month', $2::date)`,
      [req.user.id, data.work_date]
    );

    if (usedRes.rows[0].used >= monthlyLimit) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Monthly regularization limit (${monthlyLimit}) reached for this month.`,
      });
    }

    const duplicate = await client.query(
      `SELECT 1 FROM attendance_regularizations
       WHERE user_id = $1 AND work_date = $2 AND status = 'PENDING'
       LIMIT 1`,
      [req.user.id, data.work_date]
    );
    if (duplicate.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'A pending regularization already exists for this work date' });
    }

    const timezone = policyRes.rows[0]?.company_timezone || 'Asia/Kolkata';
    const localCheckIn = `${data.work_date} ${data.requested_check_in}:00`;
    const localCheckOut = `${data.work_date} ${data.requested_check_out}:00`;
    const result = await client.query(
      `INSERT INTO attendance_regularizations (user_id, work_date, requested_check_in, requested_check_out, reason)
       VALUES ($1, $2, $3::timestamp AT TIME ZONE $6, $4::timestamp AT TIME ZONE $6, $5)
       RETURNING *`,
      [req.user.id, data.work_date, localCheckIn, localCheckOut, data.reason, timezone]
    );
    await recordAudit(client, req, {
      action: 'regularization.created',
      entityType: 'attendance_regularization',
      entityId: result.rows[0].id,
      after: result.rows[0],
    });
    await client.query('COMMIT');
    res.status(201).json({ regularization: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

router.patch('/:id', requireRole('HR', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'), async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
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
       FOR UPDATE OF r, u`,
      [id]
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Regularization request not found' });
    }
    const existing = existingRes.rows[0];
    if (existing.user_id === req.user.id && req.user.role !== 'OWNER') {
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
    if ((req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') &&
        !(await canAccessUser(client, req.user, existing.user_id))) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only review regularizations for direct or indirect reports' });
    }

    const activeTimer = await client.query(
      `SELECT 1 FROM time_logs WHERE user_id = $1 AND ended_at IS NULL LIMIT 1`,
      [existing.user_id]
    );
    if (data.status === 'APPROVED' && activeTimer.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Stop the employee active timer before approving an attendance correction' });
    }

    const attendanceBefore = data.status === 'APPROVED'
      ? await client.query(
          `SELECT * FROM attendance WHERE user_id = $1 AND work_date = $2 FOR UPDATE`,
          [existing.user_id, existing.work_date]
        )
      : { rows: [] };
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
               status = 'PRESENT',
               source = 'WEB'`,
        [existing.user_id, existing.work_date, existing.requested_check_in, existing.requested_check_out]
      );
      const attendanceAfter = await client.query(
        `SELECT * FROM attendance WHERE user_id = $1 AND work_date = $2`,
        [existing.user_id, existing.work_date]
      );
      await recordAudit(client, req, {
        action: 'attendance.regularized',
        entityType: 'attendance',
        entityId: attendanceAfter.rows[0]?.id,
        before: attendanceBefore.rows[0] || null,
        after: attendanceAfter.rows[0] || null,
        reason: existing.reason,
      });
    }

    await recordAudit(client, req, {
      action: `regularization.${data.status.toLowerCase()}`,
      entityType: 'attendance_regularization',
      entityId: updatedRes.rows[0].id,
      before: existing,
      after: updatedRes.rows[0],
      reason: data.review_note || null,
    });

    await client.query('COMMIT');
    res.json({ regularization: updatedRes.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

module.exports = router;
