const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, requireRole('HR'));

router.get('/', async (req, res, next) => {
  try {
    const query = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      entity_type: z.string().trim().min(1).max(80).optional(),
    }).parse(req.query);
    const params = [];
    const conditions = [];
    if (query.entity_type) {
      params.push(query.entity_type);
      conditions.push(`a.entity_type = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const count = await db.query(`SELECT COUNT(*)::int AS total FROM audit_events a ${where}`, params);
    const total = count.rows[0].total;
    const listParams = [...params, query.limit, (query.page - 1) * query.limit];
    const result = await db.query(
      `SELECT a.*, u.name AS actor_name, u.email AS actor_email
       FROM audit_events a
       LEFT JOIN users u ON u.id = a.actor_id
       ${where}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );
    res.json({
      events: result.rows,
      pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
