require('dotenv').config();
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../config/db');

async function bootstrapAdmin() {
  const input = z.object({
    BOOTSTRAP_ADMIN_EMAIL: z.string().email(),
    BOOTSTRAP_ADMIN_NAME: z.string().min(2).max(120),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
  }).parse(process.env);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [81720461]);
    const count = await client.query('SELECT COUNT(*)::int AS count FROM users');
    if (count.rows[0].count !== 0) {
      throw new Error('Admin bootstrap requires an empty users table; no changes were made');
    }
    const passwordHash = await bcrypt.hash(input.BOOTSTRAP_ADMIN_PASSWORD, 12);
    await client.query(
      `INSERT INTO users (name, email, password_hash, role, designation, department)
       VALUES ($1, LOWER($2), $3, 'HR', 'HR Administrator', 'Human Resources')`,
      [input.BOOTSTRAP_ADMIN_NAME.trim(), input.BOOTSTRAP_ADMIN_EMAIL.trim(), passwordHash]
    );
    await client.query('COMMIT');
    console.log('Initial HR administrator created. Remove bootstrap environment variables now.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  bootstrapAdmin().catch((err) => {
    console.error(`Admin bootstrap failed: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = bootstrapAdmin;
