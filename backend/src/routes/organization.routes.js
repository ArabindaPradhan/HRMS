const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

router.get('/hierarchy', async (_req, res, next) => {
  try {
    const result = await db.query(`
      SELECT u.id, u.name, u.role, u.designation, u.department, u.manager_id, u.team_id,
             t.name AS team_name, t.leader_id AS team_leader_id
      FROM users u
      LEFT JOIN teams t ON t.id = u.team_id
      WHERE u.is_active = TRUE
      ORDER BY
        CASE u.role
          WHEN 'OWNER' THEN 1
          WHEN 'HR' THEN 2
          WHEN 'MANAGER' THEN 3
          WHEN 'JUNIOR_MANAGER' THEN 4
          WHEN 'TEAM_LEADER' THEN 5
          ELSE 6
        END,
        u.name ASC,
        u.id ASC
    `);

    const byId = new Map(result.rows.map((person) => [person.id, { ...person, reports: [] }]));
    const primaryOwner = result.rows.find((p) => p.role === 'OWNER') || null;
    const roots = [];

    for (const person of byId.values()) {
      let parent = person.manager_id != null ? byId.get(person.manager_id) : null;

      // Fallback when manager_id is not explicitly set: Team Leader (for employees) -> Owner
      if (!parent && person.role === 'EMPLOYEE' && person.team_leader_id && person.team_leader_id !== person.id) {
        parent = byId.get(person.team_leader_id) || null;
      }
      if (!parent && person.role !== 'OWNER' && primaryOwner && primaryOwner.id !== person.id) {
        parent = byId.get(primaryOwner.id) || null;
      }

      if (parent && parent.id !== person.id) {
        parent.reports.push(person);
      } else {
        roots.push(person);
      }
    }

    res.json({ people: result.rows, hierarchy: roots });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
