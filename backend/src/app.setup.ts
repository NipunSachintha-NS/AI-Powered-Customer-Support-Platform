import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { originCheck } from './common/middleware/origin-check.middleware.js';
import type { Env } from './config/env.schema.js';
import { RedisIoAdapter } from './realtime/redis-io.adapter.js';

/**
 * Global HTTP setup shared by main.ts and the e2e tests,
 * so tests run against exactly the same configuration as production.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const frontendUrl = config.get('FRONTEND_URL', { infer: true });

  if (config.get('TRUST_PROXY', { infer: true })) {
    // Trust one proxy hop, so rate limits and logs see the real client IP
    (app as NestExpressApplication).set('trust proxy', 1);
  }

  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  app.use(originCheck(frontendUrl));
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({ origin: frontendUrl, credentials: true });
  app.useWebSocketAdapter(
    new RedisIoAdapter(app, {
      redisUrl: config.get('REDIS_URL', { infer: true }),
      frontendUrl,
      channelPrefix: `resolveai:${config.get('NODE_ENV', { infer: true })}:socket.io`,
    }),
  );
}
