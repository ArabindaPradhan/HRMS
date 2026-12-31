const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../utils/audit');
const { scopeForUser, canAccessUser } = require('../utils/accessScope');

const router = express.Router();
router.use(authenticate);
const taskDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');

// Helper: check if a Team Leader manages the given team_id
async function isTeamLeaderOf(userId, teamId) {
  if (!teamId) return false;
  const res = await db.query(`SELECT 1 FROM teams WHERE id = $1 AND leader_id = $2`, [teamId, userId]);
  return res.rows.length > 0;
}

// GET /api/tasks - Role-scoped task list (?mine=true forces assigned_to = current user)
router.get('/', async (req, res, next) => {
  try {
    const { status, priority, assigned_to, project_id, mine, search, sortBy, sortDir } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    if (status && !['PENDING', 'IN_PROGRESS', 'COMPLETED'].includes(status)) {
      return res.status(400).json({ error: 'Invalid task status filter' });
    }
    if (priority && !['LOW', 'MEDIUM', 'HIGH'].includes(priority)) {
      return res.status(400).json({ error: 'Invalid task priority filter' });
    }
    if (mine !== undefined && mine !== 'true' && mine !== 'false') {
      return res.status(400).json({ error: 'mine must be true or false' });
    }
    const params = [];
    const conditions = [];

    if (mine === 'true' || req.user.role === 'EMPLOYEE') {
      params.push(req.user.id);
      conditions.push(`t.assigned_to = $${params.length}`);
    } else if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      conditions.push(
        `(t.team_id IN (SELECT id FROM teams WHERE leader_id = $${params.length}) OR t.assigned_to = $${params.length})`
      );
    } else if (req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') {
      const scope = scopeForUser(req.user, 't.assigned_to', params.length + 1);
      params.push(...scope.params);
      conditions.push(scope.sql);
    }

    if (status) {
      params.push(status);
      conditions.push(`t.status = $${params.length}`);
    }
    if (assigned_to && req.user.role !== 'EMPLOYEE' && mine !== 'true') {
      params.push(Number(assigned_to));
      conditions.push(`t.assigned_to = $${params.length}`);
    }
    if (priority) {
      params.push(priority);
      conditions.push(`t.priority = $${params.length}`);
    }
    if (project_id) {
      const pid = Number(project_id);
      if (!Number.isInteger(pid) || pid < 1) return res.status(400).json({ error: 'Invalid project_id' });
      params.push(pid);
      conditions.push(`t.project_id = $${params.length}`);
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(
        `(t.title ILIKE $${params.length} OR u.name ILIKE $${params.length} OR COALESCE(pr.name, '') ILIKE $${params.length})`
      );
    }

    const SORT_MAP = {
      title: 't.title',
      assignee_name: 'u.name',
      target_minutes: 't.target_minutes',
      status: 't.status',
      priority: 't.priority',
      created_at: 't.created_at',
    };
    const orderClause = SORT_MAP[sortBy]
      ? `${SORT_MAP[sortBy]} ${String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC'}, t.id DESC`
      : `CASE t.status WHEN 'IN_PROGRESS' THEN 1 WHEN 'PENDING' THEN 2 ELSE 3 END, t.created_at DESC`;

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const whereClause = `${where}${where ? ' AND' : ' WHERE'} t.archived_at IS NULL`;

    const countRes = await db.query(
      `SELECT COUNT(*)::int AS total FROM tasks t JOIN users u ON t.assigned_to = u.id LEFT JOIN projects pr ON t.project_id = pr.id ${whereClause}`,
      params
    );
    const total = countRes.rows[0].total;

    const listParams = [...params, limit, offset];
    const result = await db.query(
      `SELECT t.*,
              u.name AS assignee_name,
              u.employee_code AS assignee_code,
              ab.name AS assigned_by_name,
              pr.name AS project_name,
              COALESCE((SELECT SUM(
                CASE WHEN tl.ended_at IS NULL
                  THEN GREATEST(0, EXTRACT(EPOCH FROM (NOW() - tl.started_at))::int)
                  ELSE tl.duration_seconds
                END
              )::int FROM time_logs tl WHERE tl.task_id = t.id), 0) AS actual_seconds,
              EXISTS(SELECT 1 FROM time_logs tl WHERE tl.task_id = t.id AND tl.ended_at IS NULL) AS is_timer_running
       FROM tasks t
       JOIN users u ON t.assigned_to = u.id
       LEFT JOIN users ab ON t.assigned_by = ab.id
       LEFT JOIN projects pr ON t.project_id = pr.id
       ${whereClause}
       ORDER BY ${orderClause}
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const tasks = result.rows.map((row) => ({
      ...row,
      time_status: row.actual_seconds <= row.target_minutes * 60 ? 'WITHIN_TIME' : 'EXCEEDED',
    }));

    res.json({
      tasks,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    next(err);
  }
});

const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().max(5000).optional().nullable(),
  assigned_to: z.number().int().positive(),
  project_id: z.number().int().positive().optional().nullable(),
  target_minutes: z.number().int().positive(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  due_date: taskDate.optional().nullable(),
});

router.post('/', requireRole('HR', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'), async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const data = createTaskSchema.parse(req.body);
    await client.query('BEGIN');
    const empRes = await client.query(`SELECT id, team_id, is_active, role FROM users WHERE id = $1 FOR UPDATE`, [data.assigned_to]);
    if (empRes.rows.length === 0 || !empRes.rows[0].is_active || !['EMPLOYEE', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'].includes(empRes.rows[0].role)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Assigned active employee or team leader not found' });
    }
    const emp = empRes.rows[0];

    if (req.user.role === 'TEAM_LEADER') {
      const managesTeam = await isTeamLeaderOf(req.user.id, emp.team_id);
      if (!managesTeam && emp.id !== req.user.id) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Team Leaders can only assign tasks to their own team members' });
      }
    }
    if ((req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') &&
        !(await canAccessUser(client, req.user, emp.id))) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only assign tasks to your direct or indirect reports' });
    }

    const result = await client.query(
      `INSERT INTO tasks (title, description, assigned_to, assigned_by, team_id, project_id, target_minutes, priority, due_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        data.title,
        data.description || null,
        data.assigned_to,
        req.user.id,
        emp.team_id,
        data.project_id || null,
        data.target_minutes,
        data.priority,
        data.due_date || null,
      ]
    );
    await recordAudit(client, req, {
      action: 'task.created',
      entityType: 'task',
      entityId: result.rows[0].id,
      after: result.rows[0],
    });
    await client.query('COMMIT');
    res.status(201).json({ task: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().max(5000).optional().nullable(),
  assigned_to: z.number().int().positive().optional(),
  target_minutes: z.number().int().positive().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED']).optional(),
  due_date: taskDate.optional().nullable(),
});

router.patch('/:id', requireRole('HR', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'), async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid task id' });
    const data = updateTaskSchema.parse(req.body);
    await client.query('BEGIN');
    const existingRes = await client.query(`SELECT * FROM tasks WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id]);
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Task not found' });
    }
    const existing = existingRes.rows[0];

    if (req.user.role === 'TEAM_LEADER') {
      const managesTeam = await isTeamLeaderOf(req.user.id, existing.team_id);
      if (!managesTeam) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You can only update tasks within your own team' });
      }
    }
    if ((req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') &&
        !(await canAccessUser(client, req.user, existing.assigned_to))) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only update tasks assigned within your reporting hierarchy' });
    }

    const fields = [];
    const params = [];

    if (data.assigned_to !== undefined) {
      const assigneeRes = await client.query(
        `SELECT id, team_id, is_active, role FROM users WHERE id = $1 FOR UPDATE`,
        [data.assigned_to]
      );
      const assignee = assigneeRes.rows[0];
      if (!assignee || !assignee.is_active || !['EMPLOYEE', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'].includes(assignee.role)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Assignee must be an active employee or team leader' });
      }
      if (req.user.role === 'TEAM_LEADER' && (!existing.team_id || assignee.team_id !== existing.team_id)) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Team Leaders can only assign tasks to employees in their team' });
      }
      if ((req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') &&
          !(await canAccessUser(client, req.user, assignee.id))) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You can only assign tasks within your reporting hierarchy' });
      }
      if (existing.assigned_to !== assignee.id) {
        const activeTimer = await client.query(
          `SELECT 1 FROM time_logs WHERE task_id = $1 AND ended_at IS NULL LIMIT 1`, [id]
        );
        if (activeTimer.rows.length) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'Stop the active timer before reassigning this task' });
        }
      }
      fields.push('assigned_to = $' + (params.push(assignee.id)));
      fields.push('team_id = $' + (params.push(assignee.team_id)));
    }

    if (data.status !== undefined) {
      if (existing.status === 'COMPLETED' && data.status !== 'COMPLETED') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Completed tasks cannot be reopened; create a follow-up task' });
      }
      if (existing.status === 'IN_PROGRESS' && data.status === 'PENDING') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'An in-progress task cannot be reset to pending' });
      }
      const activeTimer = await client.query(
        `SELECT 1 FROM time_logs WHERE task_id = $1 AND ended_at IS NULL LIMIT 1`, [id]
      );
      if (data.status === 'COMPLETED' && activeTimer.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Stop the active timer before completing this task' });
      }
    }

    for (const key of ['title', 'description', 'target_minutes', 'priority', 'status', 'due_date']) {
      if (data[key] !== undefined) {
        params.push(data[key]);
        fields.push(`${key} = $${params.length}`);
      }
    }

    if (data.status === 'COMPLETED') {
      fields.push(`completed_at = NOW()`);
    }

    if (fields.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No fields provided to update' });
    }

    params.push(id);
    const result = await client.query(
      `UPDATE tasks SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
      params
    );
    await recordAudit(client, req, {
      action: 'task.updated',
      entityType: 'task',
      entityId: id,
      before: existing,
      after: result.rows[0],
    });
    await client.query('COMMIT');
    res.json({ task: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

router.delete('/:id', requireRole('HR', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'), async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid task id' });
    await client.query('BEGIN');
    const existingRes = await client.query(`SELECT * FROM tasks WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id]);
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Task not found' });
    }
    const existing = existingRes.rows[0];

    if (req.user.role === 'TEAM_LEADER') {
      const managesTeam = await isTeamLeaderOf(req.user.id, existing.team_id);
      if (!managesTeam) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You can only delete tasks within your own team' });
      }
    }
    if ((req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') &&
        !(await canAccessUser(client, req.user, existing.assigned_to))) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only archive tasks assigned within your reporting hierarchy' });
    }

    const activeTimer = await client.query(`SELECT 1 FROM time_logs WHERE task_id = $1 AND ended_at IS NULL LIMIT 1`, [id]);
    if (activeTimer.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Stop the active timer before archiving this task' });
    }

    await client.query(`UPDATE tasks SET archived_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
    const archived = await client.query(`SELECT * FROM tasks WHERE id = $1`, [id]);
    await recordAudit(client, req, {
      action: 'task.archived',
      entityType: 'task',
      entityId: id,
      before: existing,
      after: archived.rows[0],
    });
    await client.query('COMMIT');
    res.json({ message: 'Task archived; time history retained' });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

module.exports = router;
