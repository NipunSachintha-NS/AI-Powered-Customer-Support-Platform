import { z } from 'zod';

/**
 * Environment variables are validated once at startup.
 * A missing or invalid value stops the app at boot instead of at the first request.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
});

export type Env = z.infer<typeof envSchema>;
