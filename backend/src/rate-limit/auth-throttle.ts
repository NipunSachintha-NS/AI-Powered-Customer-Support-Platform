import { Throttle } from '@nestjs/throttler';

/**
 * Stricter limit for credential endpoints (login, register, refresh) to slow
 * down password guessing and stop Argon2 hashing from exhausting the CPU.
 * Read per request so the value from the validated environment applies.
 */
export const AuthThrottle = () =>
  Throttle({
    default: {
      ttl: 60_000,
      limit: () => Number(process.env['THROTTLE_AUTH_LIMIT'] ?? 10),
    },
  });
