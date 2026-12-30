const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../utils/audit');

const router = express.Router();
router.use(authenticate);

router.get('/', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  try {
    const params = [];
    let where = '';
    if (req.user.role === 'TEAM_LEADER') {
      params.push(req.user.id);
      where = `WHERE t.leader_id = $1`;
    }

    const result = await db.query(
      `SELECT t.*, u.name AS leader_name, u.email AS leader_email,
              (SELECT COUNT(*)::int FROM users m WHERE m.team_id = t.id AND m.is_active = TRUE) AS member_count
       FROM teams t
       LEFT JOIN users u ON t.leader_id = u.id
       ${where}
       ORDER BY t.id ASC`,
      params
    );
    res.json({ teams: result.rows });
  } catch (err) {
    next(err);
  }
});

const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(5000).optional().nullable(),
  leader_id: z.number().int().positive().optional().nullable(),
});

router.post('/', requireRole('HR'), async (req, res, next) => {
  let client;
  try {
    client = await db.pool.connect();
    const data = createTeamSchema.parse(req.body);
    await client.query('BEGIN');
    if (data.leader_id) {
      const leader = await client.query(`SELECT 1 FROM users WHERE id = $1 AND role = 'TEAM_LEADER' AND is_active = TRUE`, [data.leader_id]);
      if (!leader.rows.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Leader must be an active team leader' });
      }
    }
    const result = await client.query(
      `INSERT INTO teams (name, description, leader_id)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [data.name, data.description || null, data.leader_id || null]
    );
    const team = result.rows[0];
    if (data.leader_id) {
      await client.query(`UPDATE users SET team_id = $1, updated_at = NOW() WHERE id = $2`, [team.id, data.leader_id]);
    }
    await recordAudit(client, req, {
      action: 'team.created',
      entityType: 'team',
      entityId: team.id,
      after: team,
    });
    await client.query('COMMIT');
    res.status(201).json({ team });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

const updateTeamSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().max(5000).optional().nullable(),
  leader_id: z.number().int().positive().optional().nullable(),
});

router.patch('/:id', requireRole('HR'), async (req, res, next) => {
  let client;
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid team id' });
    const data = updateTeamSchema.parse(req.body);
    client = await db.pool.connect();
    await client.query('BEGIN');
    const current = await client.query(`SELECT * FROM teams WHERE id = $1 FOR UPDATE`, [id]);
    if (!current.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Team not found' });
    }
    if (data.leader_id) {
      const leader = await client.query(`SELECT 1 FROM users WHERE id = $1 AND role = 'TEAM_LEADER' AND is_active = TRUE`, [data.leader_id]);
      if (!leader.rows.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Leader must be an active team leader' });
      }
    }
    const fields = [];
    const params = [];

    for (const key of ['name', 'description', 'leader_id']) {
      if (data[key] !== undefined) {
        params.push(data[key]);
        fields.push(`${key} = $${params.length}`);
      }
    }
    if (fields.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No fields to update' });
    }
    params.push(id);
    const result = await client.query(
      `UPDATE teams SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Team not found' });
    }
    if (data.leader_id !== undefined && data.leader_id !== current.rows[0].leader_id) {
      if (current.rows[0].leader_id) {
        await client.query(`UPDATE users SET team_id = NULL, updated_at = NOW() WHERE id = $1 AND team_id = $2`, [current.rows[0].leader_id, id]);
      }
      if (data.leader_id) {
        await client.query(`UPDATE users SET team_id = $1, updated_at = NOW() WHERE id = $2`, [id, data.leader_id]);
      }
    }
    await recordAudit(client, req, {
      action: 'team.updated',
      entityType: 'team',
      entityId: id,
      before: current.rows[0],
      after: result.rows[0],
    });
    await client.query('COMMIT');
    res.json({ team: result.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

router.post('/:id/members', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  let client;
  try {
    const teamId = Number(req.params.id);
    if (!Number.isSafeInteger(teamId) || teamId < 1) return res.status(400).json({ error: 'Invalid team id' });
    const { user_id } = z.object({ user_id: z.number().int().positive() }).parse(req.body);
    client = await db.pool.connect();
    await client.query('BEGIN');
    if (req.user.role === 'TEAM_LEADER') {
      const owns = await client.query(`SELECT 1 FROM teams WHERE id = $1 AND leader_id = $2`, [teamId, req.user.id]);
      if (!owns.rows.length) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You can only manage your own team' });
      }
    }
    const member = await client.query(`SELECT role, is_active, team_id FROM users WHERE id = $1 FOR UPDATE`, [user_id]);
    if (!member.rows.length || member.rows[0].role !== 'EMPLOYEE' || !member.rows[0].is_active) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active employee not found' });
    }
    if (req.user.role === 'TEAM_LEADER' && member.rows[0].team_id && member.rows[0].team_id !== teamId) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Only HR can transfer an employee from another team' });
    }
    await client.query(`UPDATE users SET team_id = $1, updated_at = NOW() WHERE id = $2`, [teamId, user_id]);
    await recordAudit(client, req, {
      action: 'team.member_added',
      entityType: 'user',
      entityId: user_id,
      before: { team_id: member.rows[0].team_id },
      after: { team_id: teamId },
    });
    await client.query('COMMIT');
    res.json({ message: 'Member added to team' });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

router.delete('/:id/members/:userId', requireRole('HR', 'TEAM_LEADER'), async (req, res, next) => {
  let client;
  try {
    const teamId = Number(req.params.id);
    const userId = Number(req.params.userId);
    if (!Number.isSafeInteger(teamId) || teamId < 1 || !Number.isSafeInteger(userId) || userId < 1) {
      return res.status(400).json({ error: 'Invalid team or employee id' });
    }
    client = await db.pool.connect();
    await client.query('BEGIN');
    if (req.user.role === 'TEAM_LEADER') {
      const owns = await client.query(`SELECT 1 FROM teams WHERE id = $1 AND leader_id = $2`, [teamId, req.user.id]);
      if (!owns.rows.length) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You can only manage your own team' });
      }
    }
    const result = await client.query(`UPDATE users SET team_id = NULL, updated_at = NOW() WHERE id = $1 AND team_id = $2 AND role = 'EMPLOYEE' RETURNING id`, [userId, teamId]);
    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Team member not found' });
    }
    await recordAudit(client, req, {
      action: 'team.member_removed',
      entityType: 'user',
      entityId: userId,
      before: { team_id: teamId },
      after: { team_id: null },
    });
    await client.query('COMMIT');
    res.json({ message: 'Member removed from team' });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

module.exports = router;
