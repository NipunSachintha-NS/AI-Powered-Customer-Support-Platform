import { defineConfig } from 'vitest/config';

// Isolated test database: same Postgres server as dev, but its own database.
// Never point e2e tests at the dev database (they truncate tables).
export const TEST_DATABASE_URL =
  process.env['TEST_DATABASE_URL'] ??
  'postgresql://resolveai:resolveai@127.0.0.1:5433/resolveai_test?schema=public';

/** Redis database 1: a dev server's worker (database 0) never takes test jobs. */
export const TEST_REDIS_URL = 'redis://127.0.0.1:6379/1';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Create the DB if missing and apply migrations, once per run.
    globalSetup: ['./test/support/global-setup.ts'],
    // Truncates all tables before every test.
    setupFiles: ['./test/support/clean-db.ts'],
    // Test files share one database, so run them one at a time.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
    // Passed to the test workers; process.env wins over backend/.env (dotenv never overrides).
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      JWT_ACCESS_SECRET: 'test-only-secret-that-is-at-least-32-chars-long',
      JWT_ACCESS_TTL_SECONDS: '900',
      REFRESH_TOKEN_TTL_DAYS: '7',
      FRONTEND_URL: 'http://localhost:3000',
      // Tests sign in many times from one IP; the throttle test lowers this itself
      THROTTLE_AUTH_LIMIT: '1000',
      REDIS_URL: TEST_REDIS_URL,
      GOOGLE_CLIENT_ID: 'test-client-id',
      // Turns AI features on; the harness swaps the models for offline fakes
      OPENAI_API_KEY: 'test-key-never-sent',
      OPENAI_EMBEDDING_MODEL: 'test-embedding',
    },
  },
});
