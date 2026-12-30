const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

router.get('/hierarchy', async (_req, res, next) => {
  try {
    const result = await db.query(`
      SELECT u.id, u.name, u.role, u.designation, u.department, u.manager_id, u.team_id,
             t.name AS team_name
      FROM users u
      LEFT JOIN teams t ON t.id = u.team_id
      WHERE u.is_active = TRUE
      ORDER BY u.name ASC, u.id ASC
    `);
    const byId = new Map(result.rows.map((person) => [person.id, { ...person, reports: [] }]));
    const roots = [];
    for (const person of byId.values()) {
      const manager = person.manager_id == null ? null : byId.get(person.manager_id);
      if (manager) manager.reports.push(person);
      else roots.push(person);
    }
    res.json({ people: result.rows, hierarchy: roots });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
