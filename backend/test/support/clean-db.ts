import pg from 'pg';

// Empties every table (except Prisma's migration history) before each test.
const client = new pg.Client({ connectionString: process.env['DATABASE_URL'] });

beforeAll(async () => {
  if (!process.env['DATABASE_URL']?.includes('_test')) {
    throw new Error('e2e tests must run against a *_test database');
  }
  await client.connect();
});

beforeEach(async () => {
  await client.query(`
    DO $$ DECLARE t text; BEGIN
      SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') INTO t
      FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
      IF t IS NOT NULL THEN EXECUTE 'TRUNCATE ' || t || ' RESTART IDENTITY CASCADE'; END IF;
    END $$;`);
});

afterAll(async () => {
  await client.end();
});
