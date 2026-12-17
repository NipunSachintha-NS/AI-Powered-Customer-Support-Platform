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

  // "Continue with Google" for customers. Optional: without it the button is hidden
  GOOGLE_CLIENT_ID: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),

  // AI (OpenAI). Optional: without a key, search is keyword-only and AI
  // drafting is off. An empty value counts as not set.
  OPENAI_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  OPENAI_CHAT_MODEL: z.string().min(1).default('gpt-5.4-mini'),
  // Any OpenAI embedding model that can return 1536 dimensions (the column size)
  OPENAI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
});

export type Env = z.infer<typeof envSchema>;
