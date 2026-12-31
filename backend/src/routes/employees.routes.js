const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../utils/audit');
const { scopeForUser, validateManagerAssignment } = require('../utils/accessScope');

const router = express.Router();
router.use(authenticate);
const passwordSchema = z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
  message: 'Password must be at most 72 UTF-8 bytes',
});
const roleSchema = z.enum(['OWNER', 'HR', 'MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER', 'EMPLOYEE']);
const ROLE_RANK = {
  OWNER: 5,
  HR: 4,
  MANAGER: 3,
  JUNIOR_MANAGER: 2,
  TEAM_LEADER: 1,
  EMPLOYEE: 0,
};

router.get('/', requireRole('HR', 'MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER'), async (req, res, next) => {
  try {
    const { role, team_id, active, search, sortBy, sortDir } = req.query;
    const scope = scopeForUser(req.user, 'u.id');
    const params = [...scope.params];
    const conditions = [scope.sql];
    if (team_id) {
      params.push(Number(team_id));
      conditions.push(`u.team_id = $${params.length}`);
    }
    if (role) {
      params.push(role);
      conditions.push(`u.role = $${params.length}`);
    }
    if (active === 'true' || active === 'false') {
      params.push(active === 'true');
      conditions.push(`u.is_active = $${params.length}`);
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(
        `(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR COALESCE(u.employee_code, '') ILIKE $${params.length} OR COALESCE(u.designation, '') ILIKE $${params.length})`
      );
    }

    const SORT_MAP = {
      name: 'u.name',
      role: 'u.role',
      team_name: 't.name',
      manager_name: 'manager.name',
      is_active: 'u.is_active',
      id: 'u.id',
    };
    const sortCol = SORT_MAP[sortBy] || 'u.id';
    const dir = String(sortDir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const where = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM users u ${where}`, params);
    const total = countRes.rows[0].total;
    const listParams = [...params, limit, offset];
    const result = await db.query(
      `SELECT u.id, u.employee_code, u.name, u.email, u.role, u.designation, u.department,
              u.team_id, u.manager_id, u.is_active, u.created_at,
              t.name AS team_name, manager.name AS manager_name
       FROM users u
       LEFT JOIN teams t ON u.team_id = t.id
       LEFT JOIN users manager ON manager.id = u.manager_id
       ${where}
       ORDER BY ${sortCol} ${dir}, u.id ASC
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
  role: roleSchema.default('EMPLOYEE'),
  designation: z.string().max(100).optional().nullable(),
  department: z.string().max(100).optional().nullable(),
  team_id: z.number().int().positive().optional().nullable(),
  manager_id: z.number().int().positive().optional().nullable(),
});

router.post('/', requireRole('HR'), async (req, res, next) => {
  let client;
  try {
    const data = createEmployeeSchema.parse(req.body);
    if (req.user.role !== 'OWNER' && ROLE_RANK[data.role] >= ROLE_RANK[req.user.role]) {
      return res.status(403).json({ error: 'You can only onboard roles below your access level' });
    }
    const passwordHash = await bcrypt.hash(data.password, 12);
    const code = data.employee_code || `EMP-${crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
    client = await db.pool.connect();
    await client.query('BEGIN');
    const placeholderId = -1;
    await validateManagerAssignment(client, placeholderId, data.manager_id);
    const result = await client.query(
      `INSERT INTO users (employee_code, name, email, password_hash, role, designation, department, team_id, manager_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, employee_code, name, email, role, designation, department, team_id, manager_id, is_active, created_at`,
      [code, data.name, data.email.trim().toLowerCase(), passwordHash, data.role,
        data.designation || null, data.department || null, data.team_id || null, data.manager_id || null]
    );
    await recordAudit(client, req, {
      action: 'employee.created', entityType: 'user', entityId: result.rows[0].id, after: result.rows[0],
    });
    await client.query('COMMIT');
    res.status(201).json({ employee: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

const updateEmployeeSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: roleSchema.optional(),
  designation: z.string().max(100).optional().nullable(),
  department: z.string().max(100).optional().nullable(),
  team_id: z.number().int().positive().optional().nullable(),
  manager_id: z.number().int().positive().optional().nullable(),
  is_active: z.boolean().optional(),
  password: passwordSchema.optional(),
});

router.patch('/:id', requireRole('HR'), async (req, res, next) => {
  let client;
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid employee id' });
    const data = updateEmployeeSchema.parse(req.body);
    client = await db.pool.connect();
    await client.query('BEGIN');
    const targetRes = await client.query(
      `SELECT id, employee_code, name, email, role, designation, department, team_id, manager_id, is_active, auth_version
       FROM users WHERE id = $1 FOR UPDATE`, [id]
    );
    if (!targetRes.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Employee not found' });
    }
    const existing = targetRes.rows[0];
    if (id === req.user.id && data.role !== undefined && data.role !== existing.role) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot change your own access role' });
    }
    if (req.user.role !== 'OWNER') {
      if (id !== req.user.id && ROLE_RANK[existing.role] >= ROLE_RANK[req.user.role]) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You can only edit employees below your access level' });
      }
      if (data.role !== undefined && ROLE_RANK[data.role] >= ROLE_RANK[req.user.role]) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You can only assign access roles below your level' });
      }
    }
    if (data.manager_id !== undefined) await validateManagerAssignment(client, id, data.manager_id);

    const securityOrTeamChange = data.is_active === false || data.role !== undefined || data.team_id !== undefined;
    if (securityOrTeamChange) {
      const activeTimer = await client.query('SELECT 1 FROM time_logs WHERE user_id = $1 AND ended_at IS NULL LIMIT 1', [id]);
      if (activeTimer.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Stop the employee active timer before changing account access or team assignment' });
      }
    }

    const willLoseOwner = existing.role === 'OWNER' && existing.is_active &&
      (data.is_active === false || (data.role !== undefined && data.role !== 'OWNER'));
    if (willLoseOwner) {
      await client.query('SELECT pg_advisory_xact_lock($1)', [81720462]);
      const owners = await client.query(`SELECT id FROM users WHERE role = 'OWNER' AND is_active = TRUE FOR UPDATE`);
      if (owners.rows.length <= 1) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'At least one active Owner must remain' });
      }
    }

    const fields = [];
    const params = [];
    for (const key of ['name', 'role', 'designation', 'department', 'team_id', 'manager_id', 'is_active']) {
      if (data[key] !== undefined) {
        params.push(data[key]);
        fields.push(`${key} = $${params.length}`);
      }
    }
    if (data.password) {
      params.push(await bcrypt.hash(data.password, 12));
      fields.push(`password_hash = $${params.length}`);
    }
    if (!fields.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No fields provided to update' });
    }
    if (data.password || data.role !== undefined || data.is_active === false) fields.push('auth_version = auth_version + 1');
    if (data.is_active === false) {
      await client.query('UPDATE users SET manager_id = $1, updated_at = NOW() WHERE manager_id = $2 AND is_active = TRUE', [existing.manager_id, id]);
      await client.query('UPDATE teams SET leader_id = NULL WHERE leader_id = $1', [id]);
    }
    if (data.role !== undefined && data.role !== 'TEAM_LEADER') {
      await client.query('UPDATE teams SET leader_id = NULL WHERE leader_id = $1', [id]);
    }
    params.push(id);
    const result = await client.query(
      `UPDATE users SET ${fields.join(', ')}, updated_at = NOW()
       WHERE id = $${params.length}
       RETURNING id, employee_code, name, email, role, designation, department, team_id, manager_id, is_active, auth_version`,
      params
    );
    if (data.is_active === false || data.role !== undefined || data.password) {
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
    }
    await recordAudit(client, req, {
      action: 'employee.updated', entityType: 'user', entityId: id, before: existing, after: result.rows[0],
    });
    await client.query('COMMIT');
    res.json({ employee: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

router.delete('/:id', requireRole('HR'), async (req, res, next) => {
  let client;
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid employee id' });
    client = await db.pool.connect();
    await client.query('BEGIN');
    const target = await client.query(
      `SELECT id, employee_code, name, email, role, manager_id, team_id, is_active, auth_version
       FROM users WHERE id = $1 FOR UPDATE`, [id]
    );
    if (!target.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Employee not found' });
    }
    const employee = target.rows[0];
    if (employee.role === 'OWNER') {
      await client.query('SELECT pg_advisory_xact_lock($1)', [81720462]);
      const owners = await client.query(`SELECT id FROM users WHERE role = 'OWNER' AND is_active = TRUE FOR UPDATE`);
      if (owners.rows.length <= 1) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'At least one active Owner must remain' });
      }
      if (req.user.role !== 'OWNER') {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Only an Owner can deactivate an Owner account' });
      }
    }
    const activeTimer = await client.query('SELECT 1 FROM time_logs WHERE user_id = $1 AND ended_at IS NULL LIMIT 1', [id]);
    if (activeTimer.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Employee has an active timer; stop it before deactivation' });
    }

    // Keep active descendants reachable by their previous manager after a soft deactivation.
    await client.query('UPDATE users SET manager_id = $1, updated_at = NOW() WHERE manager_id = $2 AND is_active = TRUE', [employee.manager_id, id]);
    await client.query('UPDATE teams SET leader_id = NULL WHERE leader_id = $1', [id]);
    const result = await client.query(
      `UPDATE users SET is_active = FALSE, auth_version = auth_version + 1, updated_at = NOW()
       WHERE id = $1 RETURNING id, employee_code, name, email, role, team_id, manager_id, is_active, auth_version`, [id]
    );
    await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
    await recordAudit(client, req, {
      action: 'employee.deactivated', entityType: 'user', entityId: id, before: employee, after: result.rows[0],
    });
    await client.query('COMMIT');
    res.json({ message: 'Employee deactivated; history retained' });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

module.exports = router;
