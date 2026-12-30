require('dotenv').config();
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../config/db');

const passwordSchema = z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
  message: 'Password must be 12 or more characters and at most 72 UTF-8 bytes',
});

async function bootstrapOwner() {
  const input = z.object({
    BOOTSTRAP_OWNER_EMAIL: z.string().email().optional(),
    BOOTSTRAP_OWNER_NAME: z.string().min(2).max(120).optional(),
    BOOTSTRAP_OWNER_PASSWORD: passwordSchema.optional(),
    BOOTSTRAP_OWNER_CURRENT_PASSWORD: z.string().min(1).optional(),
  }).parse(process.env);

  if (!input.BOOTSTRAP_OWNER_EMAIL) throw new Error('BOOTSTRAP_OWNER_EMAIL is required');
  const email = input.BOOTSTRAP_OWNER_EMAIL.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [81720462]);

    const currentOwner = await client.query(`SELECT id FROM users WHERE role = 'OWNER' AND is_active = TRUE LIMIT 1`);
    if (currentOwner.rows.length) throw new Error('An active Owner already exists; bootstrap made no changes');

    const users = await client.query('SELECT COUNT(*)::int AS count FROM users');
    if (users.rows[0].count === 0) {
      if (!input.BOOTSTRAP_OWNER_NAME || !input.BOOTSTRAP_OWNER_PASSWORD) {
        throw new Error('For a new company, set BOOTSTRAP_OWNER_NAME and BOOTSTRAP_OWNER_PASSWORD');
      }
      const passwordHash = await bcrypt.hash(input.BOOTSTRAP_OWNER_PASSWORD, 12);
      const created = await client.query(`
        INSERT INTO users (name, email, password_hash, role, designation)
        VALUES ($1, $2, $3, 'OWNER', 'Owner')
        RETURNING id, name, email, role
      `, [input.BOOTSTRAP_OWNER_NAME.trim(), email, passwordHash]);
      await client.query(`
        INSERT INTO audit_events (action, entity_type, entity_id, after_data, reason)
        VALUES ('owner.bootstrapped', 'user', $1, $2::jsonb, 'Initial owner account created')
      `, [String(created.rows[0].id), JSON.stringify(created.rows[0])]);
      await client.query('COMMIT');
      console.log('Initial Owner created. Remove the bootstrap environment variables now.');
      return;
    }

    if (!input.BOOTSTRAP_OWNER_CURRENT_PASSWORD) {
      throw new Error('An existing installation requires BOOTSTRAP_OWNER_CURRENT_PASSWORD to verify the HR account');
    }
    const existing = await client.query(`
      SELECT id, name, email, role, is_active, password_hash
      FROM users WHERE LOWER(email) = $1 FOR UPDATE
    `, [email]);
    const user = existing.rows[0];
    if (!user || !user.is_active || user.role !== 'HR') {
      throw new Error('The specified email must belong to an active HR account; no changes were made');
    }
    if (!(await bcrypt.compare(input.BOOTSTRAP_OWNER_CURRENT_PASSWORD, user.password_hash))) {
      throw new Error('Current password verification failed; no changes were made');
    }

    const updated = await client.query(`
      UPDATE users SET role = 'OWNER', auth_version = auth_version + 1, updated_at = NOW()
      WHERE id = $1
      RETURNING id, name, email, role
    `, [user.id]);
    await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
    await client.query(`
      INSERT INTO audit_events (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
      VALUES ($1, 'owner.promoted', 'user', $2, $3::jsonb, $4::jsonb, 'Verified existing HR account promoted to initial Owner')
    `, [user.id, String(user.id), JSON.stringify({ id: user.id, name: user.name, email: user.email, role: user.role }), JSON.stringify(updated.rows[0])]);
    await client.query('COMMIT');
    console.log('Verified HR account promoted to Owner. Sign in again; previous sessions were revoked.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  bootstrapOwner().catch((err) => {
    console.error(`Owner bootstrap failed: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = bootstrapOwner;
