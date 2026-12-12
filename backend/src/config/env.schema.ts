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
  // Normalised to a bare origin ("http://localhost:3000/" -> "http://localhost:3000")
  FRONTEND_URL: z
    .url()
    .default('http://localhost:3000')
    .transform((url) => new URL(url).origin),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  // Set to true behind a reverse proxy / load balancer so req.ip is the client's IP
  TRUST_PROXY: z.stringbool().default(false),

  // Rate limits (requests per minute)
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
  THROTTLE_AUTH_LIMIT: z.coerce.number().int().positive().default(10),

  // Auth: HS256 needs a key of at least 32 bytes (generate with `openssl rand -base64 32`)
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
});

export type Env = z.infer<typeof envSchema>;
