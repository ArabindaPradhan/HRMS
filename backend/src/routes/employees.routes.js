const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);
const passwordSchema = z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
  message: 'Password must be at most 72 UTF-8 bytes',
});

// GET /api/employees - HR sees all; TEAM_LEADER sees their team members
router.get('/', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  try {
    const { role, team_id, active } = req.query;
    const params = [];
    const conditions = [];

    if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      conditions.push(`u.team_id IN (SELECT id FROM teams WHERE leader_id = $${params.length})`);
    } else if (team_id) {
      params.push(Number(team_id));
      conditions.push(`u.team_id = $${params.length}`);
    }

    if (role) {
      params.push(role);
      conditions.push(`u.role = $${params.length}`);
    }
    if (active !== undefined) {
      params.push(active === 'true');
      conditions.push(`u.is_active = $${params.length}`);
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const offset = (page - 1) * limit;

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM users u ${where}`, params);
    const total = countRes.rows[0].total;

    const listParams = [...params, limit, offset];
    const result = await db.query(
      `SELECT u.id, u.employee_code, u.name, u.email, u.role, u.designation, u.department, u.team_id, u.is_active, u.created_at,
              t.name AS team_name
       FROM users u
       LEFT JOIN teams t ON u.team_id = t.id
       ${where}
       ORDER BY u.id ASC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );
    res.json({
      employees: result.rows,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    next(err);
  }
});

const createEmployeeSchema = z.object({
  employee_code: z.string().min(2).max(30).optional(),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(150),
  password: passwordSchema,
  role: z.enum(['HR', 'TEAM_LEADER', 'EMPLOYEE']).default('EMPLOYEE'),
  designation: z.string().max(100).optional().nullable(),
  department: z.string().max(100).optional().nullable(),
  team_id: z.number().int().positive().optional().nullable(),
});

router.post('/', requireRole('HR'), async (req, res, next) => {
  try {
    const data = createEmployeeSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(data.password, 12);
    const code = data.employee_code || `EMP-${Date.now().toString().slice(-5)}`;

    const result = await db.query(
      `INSERT INTO users (employee_code, name, email, password_hash, role, designation, department, team_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, employee_code, name, email, role, designation, department, team_id, is_active, created_at`,
      [
        code,
        data.name,
      data.email.trim().toLowerCase(),
        passwordHash,
        data.role,
        data.designation || null,
        data.department || null,
        data.team_id || null,
      ]
    );
    res.status(201).json({ employee: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

const updateEmployeeSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(['HR', 'TEAM_LEADER', 'EMPLOYEE']).optional(),
  designation: z.string().max(100).optional().nullable(),
  department: z.string().max(100).optional().nullable(),
  team_id: z.number().int().positive().optional().nullable(),
  is_active: z.boolean().optional(),
  password: passwordSchema.optional(),
});

router.patch('/:id', requireRole('HR'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid employee id' });
    const data = updateEmployeeSchema.parse(req.body);
    if (id === req.user.id && data.role && data.role !== 'HR') {
      return res.status(409).json({ error: 'You cannot remove your own HR role' });
    }
    if (data.is_active === false || data.role !== undefined) {
      const activeTimer = await db.query(`SELECT 1 FROM time_logs WHERE user_id = $1 AND ended_at IS NULL LIMIT 1`, [id]);
      if (activeTimer.rows.length) return res.status(409).json({ error: 'Stop the employee active timer before changing account status or role' });
    }
    if (data.is_active === false || (data.role && data.role !== 'HR')) {
      const target = await db.query(`SELECT role, is_active FROM users WHERE id = $1`, [id]);
      if (target.rows[0]?.role === 'HR' && target.rows[0].is_active) {
        const activeHr = await db.query(`SELECT COUNT(*)::int AS count FROM users WHERE role = 'HR' AND is_active = TRUE`);
        if (activeHr.rows[0].count <= 1) return res.status(409).json({ error: 'At least one active HR administrator must remain' });
      }
    }
    if (data.is_active === false || (data.role !== undefined && data.role !== 'TEAM_LEADER')) {
      const ledTeams = await db.query(`SELECT 1 FROM teams WHERE leader_id = $1 LIMIT 1`, [id]);
      if (ledTeams.rows.length) return res.status(409).json({ error: 'Reassign team leadership before deactivating or changing this role' });
    }
    const fields = [];
    const params = [];

    for (const key of ['name', 'role', 'designation', 'department', 'team_id', 'is_active']) {
      if (data[key] !== undefined) {
        params.push(data[key]);
        fields.push(`${key} = $${params.length}`);
      }
    }

    if (data.password) {
      const hash = await bcrypt.hash(data.password, 12);
      params.push(hash);
      fields.push(`password_hash = $${params.length}`);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No fields provided to update' });
    }

    params.push(id);
    const result = await db.query(
      `UPDATE users SET ${fields.join(', ')}, updated_at = NOW()
       WHERE id = $${params.length}
       RETURNING id, employee_code, name, email, role, designation, department, team_id, is_active`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Employee not found' });
    }
    if (data.is_active === false || data.role !== undefined) {
      await db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [id]
      );
    }
    res.json({ employee: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole('HR'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid employee id' });
    if (id === req.user.id) {
      return res.status(400).json({ error: 'Cannot deactivate your own HR account' });
    }
    const target = await db.query(`SELECT role, is_active FROM users WHERE id = $1`, [id]);
    if (target.rows[0]?.role === 'HR' && target.rows[0].is_active) {
      const activeHr = await db.query(`SELECT COUNT(*)::int AS count FROM users WHERE role = 'HR' AND is_active = TRUE`);
      if (activeHr.rows[0].count <= 1) return res.status(409).json({ error: 'At least one active HR administrator must remain' });
    }
    const activeTimer = await db.query(`SELECT 1 FROM time_logs WHERE user_id = $1 AND ended_at IS NULL LIMIT 1`, [id]);
    if (activeTimer.rows.length) return res.status(409).json({ error: 'Employee has an active timer; stop it before deactivation' });
    const result = await db.query(`UPDATE users SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING id`, [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Employee not found' });
    }
    await db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
    res.json({ message: 'Employee deactivated; HR history retained' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
