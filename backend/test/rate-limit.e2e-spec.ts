import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

describe('Rate limiting (e2e)', () => {
  let app: INestApplication;
  const original = process.env['THROTTLE_AUTH_LIMIT'];

  beforeAll(async () => {
    // The auth limit is read per request, so lowering it here takes effect
    process.env['THROTTLE_AUTH_LIMIT'] = '3';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    process.env['THROTTLE_AUTH_LIMIT'] = original;
    await app.close();
  });

  it('answers 429 with Retry-After after too many login attempts', async () => {
    const attempt = () =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'wrong-password' });

    for (let i = 0; i < 3; i++) await attempt().expect(401);

    const res = await attempt().expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('does not apply the strict auth limit to token refresh', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer()).post('/api/auth/refresh').expect(401);
    }
  });

  it('never limits the health check', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer()).get('/api/health').expect(200);
    }
  });
});
