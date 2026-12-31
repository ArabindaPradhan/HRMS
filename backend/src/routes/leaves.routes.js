const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { getCompanyToday } = require('../utils/companyTime');
const { recordAudit } = require('../utils/audit');
const { scopeForUser, canAccessUser } = require('../utils/accessScope');

const router = express.Router();
router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const { status, leave_type, search, sortBy, sortDir } = req.query;
    const scope = scopeForUser(req.user, 'l.user_id');
    const params = [...scope.params];
    const conditions = [scope.sql];
    if (status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
      params.push(status);
      conditions.push(`l.status = $${params.length}`);
    }
    if (leave_type && ['SICK', 'CASUAL', 'EARNED', 'UNPAID'].includes(leave_type)) {
      params.push(leave_type);
      conditions.push(`l.leave_type = $${params.length}`);
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(`(u.name ILIKE $${params.length} OR l.reason ILIKE $${params.length})`);
    }
    const where = `WHERE ${conditions.join(' AND ')}`;

    const SORT_MAP = {
      employee_name: 'u.name',
      leave_type: 'l.leave_type',
      start_date: 'l.start_date',
      status: 'l.status',
      created_at: 'l.created_at',
    };
    const sortCol = SORT_MAP[sortBy] || 'l.created_at';
    const dir = String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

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
       ORDER BY ${sortCol} ${dir}, l.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const policyRes = await db.query(
      `SELECT casual_leaves_per_year, sick_leaves_per_year, earned_leaves_per_year FROM hr_policies WHERE id = 1`
    );
    const policy = policyRes.rows[0] || { casual_leaves_per_year: 12, sick_leaves_per_year: 8, earned_leaves_per_year: 15 };
    const { workDate } = await getCompanyToday(db);
    const yearStart = `${String(workDate).slice(0, 4)}-01-01`;
    const yearEnd = `${String(workDate).slice(0, 4)}-12-31`;
    const usedRes = await db.query(
      `SELECT leave_type,
              COALESCE(SUM(LEAST(end_date, $3::date) - GREATEST(start_date, $2::date) + 1), 0)::int AS days_used
       FROM leaves
       WHERE user_id = $1
         AND status IN ('PENDING', 'APPROVED')
         AND start_date <= $3::date AND end_date >= $2::date
       GROUP BY leave_type`,
      [req.user.id, yearStart, yearEnd]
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
  return !Number.isNaN(date.getTime()) && date.getUTCFullYear() > 0 && date.toISOString().slice(0, 10) === value;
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
      const allowed = limitMap[data.leave_type];
      const quotaRes = await client.query(
        `WITH years AS (
           SELECT year_num::int AS year_num,
                  MAKE_DATE(year_num::int, 1, 1) AS year_start,
                  MAKE_DATE(year_num::int, 12, 31) AS year_end
           FROM generate_series(
             EXTRACT(YEAR FROM $2::date)::int,
             EXTRACT(YEAR FROM $3::date)::int
           ) AS generated_years(year_num)
         ), yearly_usage AS (
           SELECT y.year_num, y.year_start, y.year_end,
                  (LEAST($3::date, y.year_end) - GREATEST($2::date, y.year_start) + 1)::int AS requested_days,
                  COALESCE(SUM(CASE WHEN l.id IS NULL THEN 0
                    ELSE LEAST(l.end_date, y.year_end) - GREATEST(l.start_date, y.year_start) + 1
                  END), 0)::int AS used_days
           FROM years y
           LEFT JOIN leaves l ON l.user_id = $1 AND l.leave_type = $4
             AND l.status IN ('PENDING', 'APPROVED')
             AND l.start_date <= y.year_end AND l.end_date >= y.year_start
           GROUP BY y.year_num, y.year_start, y.year_end
         )
         SELECT year_num, requested_days, used_days
         FROM yearly_usage
         WHERE requested_days + used_days > $5
         ORDER BY year_num
         LIMIT 1`,
        [req.user.id, data.start_date, data.end_date, data.leave_type, allowed]
      );
      if (quotaRes.rows.length) {
        const exceeded = quotaRes.rows[0];
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `${data.leave_type} leave quota exceeded in ${exceeded.year_num} (${exceeded.used_days} used + ${exceeded.requested_days} requested > ${allowed} allowed).`,
        });
      }
    }
    const result = await client.query(
      `INSERT INTO leaves (user_id, leave_type, start_date, end_date, reason)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.user.id, data.leave_type, data.start_date, data.end_date, data.reason]
    );
    await recordAudit(client, req, {
      action: 'leave.created',
      entityType: 'leave',
      entityId: result.rows[0].id,
      after: result.rows[0],
    });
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

router.patch('/:id', requireRole('HR', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'), async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    await client.query('BEGIN');
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid leave request ID' });
    }
    const data = reviewLeaveSchema.parse(req.body);

    const existingRes = await client.query(
      `SELECT l.*, u.team_id
       FROM leaves l
       JOIN users u ON l.user_id = u.id
       WHERE l.id = $1
       FOR UPDATE OF l, u`,
      [id]
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Leave request not found' });
    }
    const leave = existingRes.rows[0];

    if (leave.user_id === req.user.id && req.user.role !== 'OWNER') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot approve or reject your own leave request' });
    }

    if (req.user.role === 'TEAM_LEADER') {
      const teamRes = await client.query(`SELECT 1 FROM teams WHERE id = $1 AND leader_id = $2`, [
        leave.team_id,
        req.user.id,
      ]);
      if (teamRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Team Leaders can only review leaves for their own team members' });
      }
    }
    if ((req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') &&
        !(await canAccessUser(client, req.user, leave.user_id))) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only review leave for direct or indirect reports' });
    }

    const result = await client.query(
      `UPDATE leaves
       SET status = $1, review_note = $2, reviewed_by = $3, updated_at = NOW()
       WHERE id = $4 AND status = 'PENDING'
       RETURNING *`,
      [data.status, data.review_note || null, req.user.id, id]
    );
    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Only pending leave requests can be reviewed' });
    }
    await recordAudit(client, req, {
      action: `leave.${data.status.toLowerCase()}`,
      entityType: 'leave',
      entityId: result.rows[0].id,
      before: leave,
      after: result.rows[0],
      reason: data.review_note || null,
    });
    await client.query('COMMIT');
    res.json({ leave: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

module.exports = router;
