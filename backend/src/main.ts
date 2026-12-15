import type { Server } from 'node:http';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { Env } from './config/env.schema.js';

async function bootstrap() {
  const production = process.env['NODE_ENV'] === 'production';
  const app = await NestFactory.create(AppModule, {
    // In production: one JSON object per line, for log collectors, and no
    // debug lines, which name people
    logger: production
      ? new ConsoleLogger({
          json: true,
          logLevels: ['log', 'warn', 'error', 'fatal'],
        })
      : new ConsoleLogger(),
  });
  configureApp(app);
  app.enableShutdownHooks();

  // A proxy that reuses a connection just as we close it answers 502, so keep
  // idle ones open longer than it does (usually 60 s; Node's default is 5 s)
  const server = app.getHttpServer() as Server;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
