import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { originCheck } from './common/middleware/origin-check.middleware.js';
import type { Env } from './config/env.schema.js';

/**
 * Global HTTP setup shared by main.ts and the e2e tests,
 * so tests run against exactly the same configuration as production.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const frontendUrl = config.get('FRONTEND_URL', { infer: true });

  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  app.use(originCheck(frontendUrl));
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({ origin: frontendUrl, credentials: true });
}
