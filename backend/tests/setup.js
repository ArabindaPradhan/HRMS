const { spawnSync } = require('child_process');
const path = require('path');

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('Set TEST_DATABASE_URL to a dedicated disposable database ending in _test');
const databaseName = new URL(databaseUrl).pathname.replace(/^\//, '');
if (!databaseName.endsWith('_test')) throw new Error('Refusing to modify a database whose name does not end in _test');

for (const script of ['src/db/migrate.js', 'src/db/seed.js']) {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '..', script)], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
