const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../utils/audit');
const { isValidTimezone } = require('../utils/companyTime');

const router = express.Router();
router.use(authenticate);
const localTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Time must be a valid HH:mm value');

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
  shift_start_time: localTimeSchema.optional(),
  shift_end_time: localTimeSchema.optional(),
  grace_minutes: z.number().int().min(0).max(180).optional(),
  company_timezone: z.string().trim().min(1).max(64).refine(isValidTimezone, 'Invalid IANA timezone').optional(),
});

router.patch('/', requireRole('HR'), async (req, res, next) => {
  let client;
  try {
    const data = updatePolicySchema.parse(req.body);
    client = await db.pool.connect();
    await client.query('BEGIN');
    const beforeRes = await client.query(`SELECT * FROM hr_policies WHERE id = 1 FOR UPDATE`);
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
      'company_timezone',
    ]) {
      if (data[key] !== undefined) {
        params.push(data[key]);
        fields.push(`${key} = $${params.length}`);
      }
    }

    if (fields.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      client = null;
      return res.status(400).json({ error: 'No policy fields provided' });
    }

    params.push(req.user.id);
    const result = await client.query(
      `UPDATE hr_policies
       SET ${fields.join(', ')}, updated_by = $${params.length}, updated_at = NOW()
       WHERE id = 1
       RETURNING *`,
      params
    );
    await recordAudit(client, req, {
      action: 'policy.updated',
      entityType: 'hr_policy',
      entityId: '1',
      before: beforeRes.rows[0],
      after: result.rows[0],
    });
    await client.query('COMMIT');
    client.release();
    client = null;
    res.json({ policy: result.rows[0] });
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
    next(err);
  }
});

module.exports = router;
