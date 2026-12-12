import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const REGISTER = {
  organizationName: 'Acme Corp',
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'Ada@Example.com',
  password: 'correct horse battery',
};

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(() => app.close());

  /** Returns the raw Set-Cookie line for the refresh token. */
  const refreshCookieLine = (res: request.Response): string => {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    const line = header?.find((c) => c.startsWith('refresh_token='));
    if (!line) throw new Error('refresh_token cookie not set');
    return line;
  };
  /** "refresh_token=abc; Path=..." -> "refresh_token=abc" */
  const cookiePair = (line: string) => line.split(';')[0]!;

  const register = (overrides: Partial<typeof REGISTER> = {}) =>
    http()
      .post('/api/auth/register')
      .send({ ...REGISTER, ...overrides });

  const login = (email = REGISTER.email, password = REGISTER.password) =>
    http().post('/api/auth/login').send({ email, password });

  describe('POST /api/auth/register', () => {
    it('creates the org and admin, sets the cookie, hides the hash', async () => {
      const res = await register().expect(201);

      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.user).toMatchObject({
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
        role: 'ADMIN',
      });
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('argon2');

      const cookie = refreshCookieLine(res);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/Path=\/api\/auth(;|$)/);
      expect(cookie).toMatch(/SameSite=Lax/i);

      const org = await prisma.organization.findUnique({
        where: { id: res.body.user.organizationId },
      });
      expect(org?.name).toBe('Acme Corp');
    });

    it('answers 409 for a duplicate email, ignoring case', async () => {
      await register().expect(201);
      await register({ email: 'ADA@example.com' }).expect(409);
      expect(await prisma.user.count()).toBe(1);
    });

    it.each([
      ['invalid email', { email: 'nope' }],
      ['short password', { password: 'short' }],
      ['empty organization name', { organizationName: '' }],
      ['missing first name', { firstName: undefined }],
    ])('answers 400 for %s', async (_name, override) => {
      await register(override as Partial<typeof REGISTER>).expect(400);
      expect(await prisma.user.count()).toBe(0);
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      await register().expect(201);
    });

    it('signs in and sets a refresh cookie', async () => {
      const res = await login('ADA@example.com').expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.user.email).toBe('ada@example.com');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(refreshCookieLine(res)).toMatch(/HttpOnly/i);
    });

    it('gives the same 401 for a wrong password and an unknown email', async () => {
      const wrong = await login(REGISTER.email, 'wrong password!').expect(401);
      const unknown = await login('ghost@example.com').expect(401);
      expect(wrong.body.message).toBe('Invalid email or password');
      expect(unknown.body.message).toBe('Invalid email or password');
    });

    it('answers 400 for a malformed body', async () => {
      await http().post('/api/auth/login').send({ email: 'x' }).expect(400);
    });

    it('rejects a deactivated user', async () => {
      await prisma.user.updateMany({ data: { isActive: false } });
      const res = await login().expect(401);
      expect(res.body.message).toBe('Invalid email or password');
    });
  });

  describe('GET /api/auth/me', () => {
    it('returns the current user with a valid token', async () => {
      const { body } = await register().expect(201);
      const res = await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);
      expect(res.body).toEqual(body.user);
    });

    it('answers 401 without a token', async () => {
      await http().get('/api/auth/me').expect(401);
    });

    it('answers 401 for a garbage token', async () => {
      await http()
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not.a.jwt')
        .expect(401);
    });

    it('answers 401 for a deactivated user with a still-valid token', async () => {
      const { body } = await register().expect(201);
      await prisma.user.update({
        where: { id: body.user.id },
        data: { isActive: false },
      });
      await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(401);
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('answers 401 without a cookie', async () => {
      await http().post('/api/auth/refresh').expect(401);
    });

    it('rotates the token and rejects the old one', async () => {
      const first = cookiePair(refreshCookieLine(await register().expect(201)));

      const res = await http()
        .post('/api/auth/refresh')
        .set('Cookie', first)
        .expect(200);
      const second = cookiePair(refreshCookieLine(res));
      expect(second).not.toBe(first);
      expect(res.body.accessToken).toEqual(expect.any(String));

      // Within the grace window a replay is treated as a race (409)...
      await http().post('/api/auth/refresh').set('Cookie', first).expect(409);
      // ...and the session stays valid: the newest token still works.
      await http().post('/api/auth/refresh').set('Cookie', second).expect(200);
    });

    it('keeps the cookie when losing a concurrent refresh race', async () => {
      const first = cookiePair(refreshCookieLine(await register().expect(201)));
      await http().post('/api/auth/refresh').set('Cookie', first).expect(200);

      const res = await http()
        .post('/api/auth/refresh')
        .set('Cookie', first)
        .expect(409);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('revokes the whole family, newest token included, on reuse', async () => {
      const first = cookiePair(refreshCookieLine(await register().expect(201)));
      const second = cookiePair(
        refreshCookieLine(
          await http()
            .post('/api/auth/refresh')
            .set('Cookie', first)
            .expect(200),
        ),
      );

      // Pretend the first token was spent long ago (past the race grace window)
      await prisma.refreshToken.updateMany({
        where: { usedAt: { not: null } },
        data: { usedAt: new Date(Date.now() - 60_000) },
      });

      // Replaying the spent token is detected as theft...
      await http().post('/api/auth/refresh').set('Cookie', first).expect(401);
      // ...and the legitimate newest token no longer works either.
      await http().post('/api/auth/refresh').set('Cookie', second).expect(401);
      expect(
        await prisma.refreshToken.count({ where: { revokedAt: null } }),
      ).toBe(0);
    });

    it('refuses to refresh for a deactivated user', async () => {
      const first = cookiePair(refreshCookieLine(await register().expect(201)));
      await prisma.user.updateMany({ data: { isActive: false } });
      await http().post('/api/auth/refresh').set('Cookie', first).expect(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('answers 204, clears the cookie and revokes the session', async () => {
      const cookie = cookiePair(
        refreshCookieLine(await register().expect(201)),
      );

      const res = await http()
        .post('/api/auth/logout')
        .set('Cookie', cookie)
        .expect(204);
      expect(refreshCookieLine(res)).toMatch(/refresh_token=;/);

      await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    });

    it('answers 204 even without a cookie', async () => {
      await http().post('/api/auth/logout').expect(204);
    });
  });

  describe('CSRF origin check', () => {
    it('rejects a login posted from another site', async () => {
      await register().expect(201);
      await login().set('Origin', 'https://evil.example').expect(403);
    });

    it('accepts requests from the frontend origin', async () => {
      await register().expect(201);
      await login().set('Origin', 'http://localhost:3000').expect(200);
    });
  });

  describe('Authorization header', () => {
    it('accepts a lower-case bearer scheme', async () => {
      const { accessToken } = (await register().expect(201)).body as {
        accessToken: string;
      };
      await http()
        .get('/api/auth/me')
        .set('Authorization', `bearer ${accessToken}`)
        .expect(200);
    });
  });
});
