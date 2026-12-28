const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

router.get('/', async (_req, res, next) => {
  try {
    const result = await db.query(`SELECT * FROM hr_policies WHERE id = 1`);
    res.json({ policy: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

const updatePolicySchema = z.object({
  casual_leaves_per_year: z.number().int().min(0).max(365).optional(),
  sick_leaves_per_year: z.number().int().min(0).max(365).optional(),
  earned_leaves_per_year: z.number().int().min(0).max(365).optional(),
  regularizations_per_month: z.number().int().min(0).max(31).optional(),
  shift_start_time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  shift_end_time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  grace_minutes: z.number().int().min(0).max(180).optional(),
});

router.patch('/', requireRole('HR'), async (req, res, next) => {
  try {
    const data = updatePolicySchema.parse(req.body);
    const fields = [];
    const params = [];

    for (const key of [
      'casual_leaves_per_year',
      'sick_leaves_per_year',
      'earned_leaves_per_year',
      'regularizations_per_month',
      'shift_start_time',
      'shift_end_time',
      'grace_minutes',
    ]) {
      if (data[key] !== undefined) {
        params.push(data[key]);
        fields.push(`${key} = $${params.length}`);
      }
    }

    if (fields.length === 0) return res.status(400).json({ error: 'No policy fields provided' });

    params.push(req.user.id);
    const result = await db.query(
      `UPDATE hr_policies
       SET ${fields.join(', ')}, updated_by = $${params.length}, updated_at = NOW()
       WHERE id = 1
       RETURNING *`,
      params
    );
    res.json({ policy: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
