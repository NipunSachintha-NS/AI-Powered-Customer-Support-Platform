import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from 'jose';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { GoogleKeys } from '../src/auth/google.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const PASSWORD = 'correct horse battery';

describe('Google sign-in (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let privateKey: CryptoKey;
  let keysDown = false;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const local = createLocalJWKSet({
      keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' }],
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GoogleKeys)
      .useValue({
        get: (...args: Parameters<typeof local>) => {
          if (keysDown) throw new TypeError('fetch failed');
          return local(...args);
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());

  let adminToken: string;
  beforeEach(async () => {
    keysDown = false;
    const res = await http()
      .post('/api/auth/register')
      .send({
        organizationName: 'Acme',
        firstName: 'Ada',
        lastName: 'Admin',
        email: 'ada@acme.test',
        password: PASSWORD,
      })
      .expect(201);
    adminToken = res.body.accessToken;
    await http()
      .post('/api/users')
      .auth(adminToken, { type: 'bearer' })
      .send({
        email: 'cara@gmail.test',
        password: PASSWORD,
        firstName: 'Cara',
        lastName: 'Customer',
        role: 'CUSTOMER',
      })
      .expect(201);
  });

  interface TokenOptions {
    claims?: Record<string, unknown>;
    audience?: string;
    issuer?: string;
    expires?: number;
    key?: CryptoKey;
  }
  const token = (o: TokenOptions = {}) =>
    new SignJWT({
      email: 'Cara@gmail.test',
      email_verified: true,
      sub: 'google-cara',
      ...o.claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(o.issuer ?? 'https://accounts.google.com')
      .setAudience(o.audience ?? 'test-client-id')
      .setIssuedAt()
      .setExpirationTime(o.expires ?? Math.floor(Date.now() / 1000) + 3600)
      .sign(o.key ?? privateKey);
  const signIn = async (o?: TokenOptions) =>
    http()
      .post('/api/auth/google')
      .send({ credential: await token(o) });
  const cara = () =>
    prisma.user.findUniqueOrThrow({ where: { email: 'cara@gmail.test' } });

  it('tells the sign-in page the client ID', async () => {
    const res = await http().get('/api/auth/google').expect(200);
    expect(res.body).toEqual({ clientId: 'test-client-id' });
  });

  it('signs a customer in, links the account and records it', async () => {
    const res = await signIn();
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      email: 'cara@gmail.test',
      role: 'CUSTOMER',
    });
    expect(JSON.stringify(res.body)).not.toContain('google');
    expect(String(res.headers['set-cookie'])).toMatch(
      /refresh_token=.*HttpOnly/i,
    );
    await http()
      .get('/api/auth/me')
      .auth(res.body.accessToken, { type: 'bearer' })
      .expect(200);
    expect((await cara()).googleId).toBe('google-cara');
    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'LOGIN_SUCCEEDED' },
    });
    expect(entry.metadata).toEqual({ method: 'google' });
  });

  it('still knows the customer after their Google email changes', async () => {
    await signIn();
    const res = await signIn({ claims: { email: 'new@gmail.test' } });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('cara@gmail.test');
  });

  it('refuses another Google account with the same email', async () => {
    await signIn();
    const res = await signIn({ claims: { sub: 'someone-else' } });
    expect(res.status).toBe(403);
    expect((await cara()).googleId).toBe('google-cara');
  });

  it('refuses staff, unknown people and deactivated customers', async () => {
    const staff = await signIn({
      claims: { email: 'ada@acme.test', sub: 'google-ada' },
    });
    expect(staff.status).toBe(403);
    const unknown = await signIn({
      claims: { email: 'ghost@gmail.test', sub: 'google-ghost' },
    });
    expect(unknown.status).toBe(403);
    expect(await prisma.user.count()).toBe(2);

    await prisma.user.update({
      where: { email: 'cara@gmail.test' },
      data: { isActive: false },
    });
    expect((await signIn()).status).toBe(403);
  });

  it('refuses a linked customer who became staff', async () => {
    await signIn();
    await prisma.user.update({
      where: { email: 'cara@gmail.test' },
      data: { role: 'AGENT' },
    });
    expect((await signIn()).status).toBe(403);
  });

  it('answers 401 for tokens Google did not make for us', async () => {
    const other = await generateKeyPair('RS256');
    const bad: TokenOptions[] = [
      { key: other.privateKey },
      { audience: 'another-website' },
      { issuer: 'https://evil.test' },
      { expires: Math.floor(Date.now() / 1000) - 600 },
      { claims: { email_verified: false } },
    ];
    for (const o of bad) expect((await signIn(o)).status).toBe(401);
    await http()
      .post('/api/auth/google')
      .send({ credential: 'nonsense' })
      .expect(401);
    await http().post('/api/auth/google').send({}).expect(400);
    expect((await cara()).googleId).toBeNull();
  });

  it("answers 503 when Google's keys can't be loaded", async () => {
    keysDown = true;
    expect((await signIn()).status).toBe(503);
  });
});
