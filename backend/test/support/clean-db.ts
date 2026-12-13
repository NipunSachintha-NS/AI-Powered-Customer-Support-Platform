import pg from 'pg';

// Empties every table (except Prisma's migration history) before each test.
const client = new pg.Client({ connectionString: process.env['DATABASE_URL'] });

beforeAll(async () => {
  if (!process.env['DATABASE_URL']?.includes('_test')) {
    throw new Error('e2e tests must run against a *_test database');
  }
  await client.connect();
});

const TRUNCATE_ALL = `
  DO $$ DECLARE t text; BEGIN
    SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') INTO t
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
    IF t IS NOT NULL THEN EXECUTE 'TRUNCATE ' || t || ' RESTART IDENTITY CASCADE'; END IF;
  END $$;`;

const DEADLOCK = '40P01';

beforeEach(async () => {
  // A background job from the previous test (indexing an article) can still
  // hold row locks, and TRUNCATE can deadlock with it. Postgres aborts one
  // side; try again. The job then finds its article gone and does nothing.
  for (let attempt = 1; ; attempt++) {
    try {
      await client.query(TRUNCATE_ALL);
      return;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== DEADLOCK || attempt === 5) throw error;
    }
  }
});

afterAll(async () => {
  await client.end();
});
