const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');

async function migrate() {
  const client = await pool.connect();
  try {
    // Prevent two service instances from applying the same migration together.
    await client.query('SELECT pg_advisory_lock($1)', [81720460]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(100) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const migrationDir = path.join(__dirname, 'migrations');
    const migrations = [
      { version: '001_initial_schema', file: path.join(__dirname, 'schema.sql') },
      ...fs.readdirSync(migrationDir)
        .filter((file) => /^\d{3}_[a-z0-9_]+\.sql$/i.test(file))
        .sort()
        .map((file) => ({ version: path.basename(file, '.sql'), file: path.join(migrationDir, file) })),
    ];

    for (const migration of migrations) {
      const alreadyApplied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        [migration.version]
      );
      if (alreadyApplied.rows.length) continue;

      const sql = fs.readFileSync(migration.file, 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [migration.version]);
        await client.query('COMMIT');
        console.log(`Applied database migration ${migration.version}.`);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }
    console.log('Database migrations completed successfully.');
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [81720460]).catch(() => {});
    client.release();
  }
}

if (require.main === module) {
  migrate()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}

module.exports = migrate;
