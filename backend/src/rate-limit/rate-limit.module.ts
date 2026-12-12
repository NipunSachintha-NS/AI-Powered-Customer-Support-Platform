import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import type { Env } from '../config/env.schema.js';

/**
 * Global rate limit: a budget per signed-in user, or per IP for public routes.
 * Must be imported AFTER AuthModule: global guards run in module order, so
 * JwtAuthGuard has already set request.user when the throttler runs.
 *
 * Counters live in memory (fine for one instance). With several instances,
 * switch to a Redis-backed storage so they share counts.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [
          { ttl: 60_000, limit: config.get('THROTTLE_LIMIT', { infer: true }) },
        ],
        getTracker: (req: Record<string, unknown>) => {
          const { user, ip } = req as Partial<AuthenticatedRequest>;
          return user ? `user:${user.id}` : `ip:${ip}`;
        },
      }),
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class RateLimitModule {}
