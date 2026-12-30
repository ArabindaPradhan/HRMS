const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { scopeForUser } = require('../utils/accessScope');

const router = express.Router();
router.use(authenticate);

function parseId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

router.get('/', async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];

    if (req.user.role === 'EMPLOYEE') {
      params.push(req.user.id);
      conditions.push(`p.team_id = (SELECT team_id FROM users WHERE id = $${params.length})`);
    } else if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      conditions.push(`(p.team_id IN (SELECT id FROM teams WHERE leader_id = $${params.length}) OR p.created_by = $${params.length})`);
    } else if (req.user.role === 'MANAGER' || req.user.role === 'JUNIOR_MANAGER') {
      params.push(req.user.id);
      const scope = scopeForUser(req.user, 'tk.assigned_to', params.length);
      conditions.push(`(p.created_by = $${params.length} OR EXISTS (
        SELECT 1 FROM tasks tk WHERE tk.project_id = p.id AND tk.archived_at IS NULL AND ${scope.sql}
      ))`);
    }

    if (req.query.team_id) {
      const tid = parseId(req.query.team_id);
      if (!tid) return res.status(400).json({ error: 'Invalid team_id' });
      params.push(tid);
      conditions.push(`p.team_id = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const taskScope = scopeForUser(req.user, 'tk.assigned_to', params.length ? 1 : 1);
    const result = await db.query(
      `SELECT p.*, t.name AS team_name,
              (SELECT COUNT(*)::int FROM tasks tk WHERE tk.project_id = p.id AND tk.archived_at IS NULL AND ${taskScope.sql}) AS task_count
       FROM projects p
       LEFT JOIN teams t ON p.team_id = t.id
       ${where}
       ORDER BY p.status ASC, p.created_at DESC`,
      params
    );
    res.json({ projects: result.rows });
  } catch (err) {
    next(err);
  }
});

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  team_id: z.number().int().positive().optional().nullable(),
});

router.post('/', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  try {
    const data = createProjectSchema.parse(req.body);
    let teamId = data.team_id || null;

    if (req.user.role === 'TEAM_LEADER') {
      const ledRes = await db.query(`SELECT id FROM teams WHERE leader_id = $1 ORDER BY id ASC`, [req.user.id]);
      const ledIds = ledRes.rows.map((r) => r.id);
      if (ledIds.length === 0) {
        return res.status(403).json({ error: 'You must lead a team to create a project' });
      }
      if (teamId && !ledIds.includes(teamId)) {
        return res.status(403).json({ error: 'Team Leaders can only create projects for their own team' });
      }
      teamId = teamId || ledIds[0];
    }

    const result = await db.query(
      `INSERT INTO projects (name, description, team_id, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [data.name, data.description || null, teamId, req.user.id]
    );
    res.status(201).json({ project: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
});

router.patch('/:id', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid project ID' });
    const existingRes = await db.query(`SELECT * FROM projects WHERE id = $1`, [id]);
    if (existingRes.rows.length === 0) return res.status(404).json({ error: 'Project not found' });
    const existing = existingRes.rows[0];

    if (req.user.role === 'TEAM_LEADER') {
      const owns = await db.query(`SELECT 1 FROM teams WHERE id = $1 AND leader_id = $2`, [existing.team_id, req.user.id]);
      if (owns.rows.length === 0) return res.status(403).json({ error: 'You can only update your own team projects' });
    }

    const data = updateProjectSchema.parse(req.body);
    const fields = [];
    const params = [];
    for (const key of ['name', 'description', 'status']) {
      if (data[key] !== undefined) {
        params.push(data[key]);
        fields.push(`${key} = $${params.length}`);
      }
    }
    if (fields.length === 0) return res.status(400).json({ error: 'No fields provided' });

    params.push(id);
    const result = await db.query(`UPDATE projects SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
    res.json({ project: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
