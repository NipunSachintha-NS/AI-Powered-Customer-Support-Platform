import { execSync } from 'node:child_process';
import pg from 'pg';
import { TEST_DATABASE_URL } from '../../vitest.config.e2e.js';

/** Runs once before all e2e files: ensure `resolveai_test` exists, then migrate it. */
export default async function setup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/i.test(dbName) || !dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to use "${dbName}": test DB name must end in _test`,
    );
  }

  // Connect to the maintenance database to create the test database if missing.
  const admin = new pg.Client({
    connectionString: TEST_DATABASE_URL.replace(`/${dbName}`, '/postgres'),
  });
  await admin.connect();
  try {
    const { rowCount } = await admin.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbName],
    );
    if (!rowCount) await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }

  // Apply migrations to the test database only.
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
