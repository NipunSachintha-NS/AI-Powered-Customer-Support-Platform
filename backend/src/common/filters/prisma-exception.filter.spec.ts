import { Controller, Get, type INestApplication, Param } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaExceptionFilter } from './prisma-exception.filter.js';

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError(`test ${code}`, {
    code,
    clientVersion: 'test',
  });

@Controller()
class ThrowingController {
  @Get(':code')
  fail(@Param('code') code: string): never {
    throw prismaError(code);
  }
}

describe('PrismaExceptionFilter', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ThrowingController],
      providers: [{ provide: APP_FILTER, useClass: PrismaExceptionFilter }],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(() => app.close());

  it.each([
    ['P2034', 409],
    ['P2002', 409],
    ['P2003', 409],
    ['P2025', 404],
    ['P2028', 503],
    ['P2000', 500], // anything else stays a 500
  ])('answers %s with %i', async (code, status) => {
    const res = await request(app.getHttpServer()).get(`/${code}`);
    expect(res.status).toBe(status);
    // Never leaks the database error text
    expect(JSON.stringify(res.body)).not.toContain(`test ${code}`);
  });
});
