import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  it('GET /api/health is public', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/health/ready says whether the database answers', async () => {
    const ready = () => request(app.getHttpServer()).get('/api/health/ready');
    await ready().expect(200, { status: 'ok' });

    const down = new Error('connect ECONNREFUSED db.internal:5432');
    const prisma = app.get(PrismaService);
    const query = vi.spyOn(prisma, '$queryRawUnsafe').mockRejectedValue(down);
    const res = await ready().expect(503);
    expect(JSON.stringify(res.body)).not.toContain('db.internal');
    // The process itself is fine: restarting it wouldn't help
    await request(app.getHttpServer()).get('/api/health').expect(200);
    query.mockRestore();
    await ready().expect(200);
  });
});
