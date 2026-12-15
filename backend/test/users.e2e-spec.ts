import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

type RoleName = 'ADMIN' | 'MANAGER' | 'AGENT' | 'CUSTOMER';

interface Session {
  id: string;
  email: string;
  password: string;
  token: string;
  /** "refresh_token=abc" */
  cookie: string;
}

const PASSWORD = 'correct horse battery';
const UNKNOWN_ID = '0198a000-0000-7000-8000-000000000000';

describe('Users and role-based access (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  // Each user creation and sign-in hashes with argon2, so setup-heavy tests
  // can be slow on a busy machine.
  vi.setConfig({ testTimeout: 60_000 });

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

  const cookieOf = (res: request.Response): string => {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    const line = header?.find((c) => c.startsWith('refresh_token='));
    if (!line) throw new Error('refresh_token cookie not set');
    return line.split(';')[0]!;
  };

  const toSession = (res: request.Response, password: string): Session => ({
    id: res.body.user.id,
    email: res.body.user.email,
    password,
    token: res.body.accessToken,
    cookie: cookieOf(res),
  });

  const login = (email: string, password: string) =>
    http().post('/api/auth/login').send({ email, password });

  /** Registers a new organization and returns its admin. */
  const registerOrg = async (name: string): Promise<Session> => {
    const res = await http()
      .post('/api/auth/register')
      .send({
        organizationName: name,
        firstName: 'Admin',
        lastName: name,
        email: `admin@${name.toLowerCase()}.example`,
        password: PASSWORD,
      })
      .expect(201);
    return toSession(res, PASSWORD);
  };

  let counter = 0;
  /** Creates a user through the API as `by`, then signs them in. */
  const makeUser = async (
    by: Session,
    role: RoleName,
    extra: { firstName?: string; lastName?: string; email?: string } = {},
  ): Promise<Session> => {
    counter += 1;
    const email = extra.email ?? `${role.toLowerCase()}${counter}@x.example`;
    await http()
      .post('/api/users')
      .set('Authorization', `Bearer ${by.token}`)
      .send({
        email,
        firstName: extra.firstName ?? 'First',
        lastName: extra.lastName ?? `Last${counter}`,
        role,
        password: PASSWORD,
      })
      .expect(201);
    return toSession(await login(email, PASSWORD).expect(200), PASSWORD);
  };

  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const get = (s: Session, url: string) =>
    http().get(url).set('Authorization', `Bearer ${s.token}`);
  const patch = (s: Session, url: string, body: object) =>
    http().patch(url).set('Authorization', `Bearer ${s.token}`).send(body);
  const post = (s: Session, url: string, body: object) =>
    http().post(url).set('Authorization', `Bearer ${s.token}`).send(body);

  const newUserBody = (role: RoleName, email = 'new@x.example') => ({
    email,
    firstName: 'New',
    lastName: 'User',
    role,
    password: PASSWORD,
  });

  describe('authentication', () => {
    it('answers 401 without a token on every endpoint', async () => {
      await http().get('/api/users').expect(401);
      await http().get(`/api/users/${UNKNOWN_ID}`).expect(401);
      await http().post('/api/users').send(newUserBody('AGENT')).expect(401);
      await http().patch(`/api/users/${UNKNOWN_ID}`).send({}).expect(401);
      await http().patch('/api/users/me').send({ firstName: 'a' }).expect(401);
      await http().post('/api/users/me/password').send({}).expect(401);
    });
  });

  describe('role matrix', () => {
    it.each(['AGENT', 'CUSTOMER'] as const)(
      '%s gets 403 on list, create and update',
      async (role) => {
        const admin = await registerOrg('Acme');
        const user = await makeUser(admin, role);
        const other = await makeUser(admin, 'AGENT');

        await get(user, '/api/users').expect(403);
        await post(user, '/api/users', newUserBody('CUSTOMER')).expect(403);
        await patch(user, `/api/users/${other.id}`, {
          firstName: 'Hacked',
        }).expect(403);
        await patch(user, `/api/users/${user.id}`, {
          firstName: 'Self',
        }).expect(403);

        expect(
          await prisma.user.count({ where: { firstName: 'Hacked' } }),
        ).toBe(0);
      },
    );

    it.each(['ADMIN', 'MANAGER'] as const)(
      '%s can list users',
      async (role) => {
        const admin = await registerOrg('Acme');
        const actor = role === 'ADMIN' ? admin : await makeUser(admin, role);
        const res = await get(actor, '/api/users').expect(200);
        expect(res.body.data.length).toBeGreaterThanOrEqual(1);
        expect(res.body.nextCursor).toBeNull();
      },
    );

    it('never exposes the password hash', async () => {
      const admin = await registerOrg('Acme');
      const list = await get(admin, '/api/users').expect(200);
      expect(JSON.stringify(list.body)).not.toMatch(/passwordHash|argon2/);
      const created = await post(
        admin,
        '/api/users',
        newUserBody('AGENT'),
      ).expect(201);
      expect(JSON.stringify(created.body)).not.toMatch(/passwordHash|argon2/);
    });
  });

  describe('GET /api/users/:id', () => {
    it('lets admin and manager read any user in their org', async () => {
      const admin = await registerOrg('Acme');
      const manager = await makeUser(admin, 'MANAGER');
      const agent = await makeUser(admin, 'AGENT');

      const a = await get(admin, `/api/users/${agent.id}`).expect(200);
      expect(a.body).toMatchObject({ id: agent.id, role: 'AGENT' });
      await get(manager, `/api/users/${admin.id}`).expect(200);
    });

    it('lets agents and customers read only themselves', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      const customer = await makeUser(admin, 'CUSTOMER');

      await get(agent, `/api/users/${agent.id}`).expect(200);
      await get(customer, `/api/users/${customer.id}`).expect(200);
      await get(agent, `/api/users/${customer.id}`).expect(403);
      await get(customer, `/api/users/${admin.id}`).expect(403);
    });

    it('answers 404 for an unknown id and 400 for a non-uuid', async () => {
      const admin = await registerOrg('Acme');
      await get(admin, `/api/users/${UNKNOWN_ID}`).expect(404);
      await get(admin, '/api/users/not-a-uuid').expect(400);
    });
  });

  describe('tenant isolation', () => {
    it('keeps organizations apart', async () => {
      const adminA = await registerOrg('Alpha');
      const adminB = await registerOrg('Beta');
      const agentA = await makeUser(adminA, 'AGENT');
      const agentB = await makeUser(adminB, 'AGENT');

      const list = await get(adminA, '/api/users').expect(200);
      const ids = list.body.data.map((u: { id: string }) => u.id);
      expect(ids).toEqual(expect.arrayContaining([adminA.id, agentA.id]));
      expect(ids).not.toContain(adminB.id);
      expect(ids).not.toContain(agentB.id);
      expect(
        list.body.data.every(
          (u: { organizationId: string }) =>
            u.organizationId === list.body.data[0].organizationId,
        ),
      ).toBe(true);

      await get(adminA, `/api/users/${agentB.id}`).expect(404);
      await patch(adminA, `/api/users/${agentB.id}`, {
        firstName: 'Pwned',
      }).expect(404);
      await patch(adminA, `/api/users/${agentB.id}`, {
        isActive: false,
      }).expect(404);

      const untouched = await prisma.user.findUniqueOrThrow({
        where: { id: agentB.id },
      });
      expect(untouched.firstName).toBe('First');
      expect(untouched.isActive).toBe(true);
    });

    it('creates users in the actor organization only', async () => {
      const adminA = await registerOrg('Alpha');
      const created = await post(
        adminA,
        '/api/users',
        newUserBody('AGENT'),
      ).expect(201);
      const dbAdmin = await prisma.user.findUniqueOrThrow({
        where: { id: adminA.id },
      });
      expect(created.body.organizationId).toBe(dbAdmin.organizationId);
    });

    it('does not let a cursor from another org leak rows', async () => {
      const adminA = await registerOrg('Alpha');
      const adminB = await registerOrg('Beta');
      await makeUser(adminB, 'AGENT');
      const res = await get(adminA, `/api/users?cursor=${UNKNOWN_ID}`).expect(
        200,
      );
      expect(res.body.data.map((u: { id: string }) => u.id)).toEqual([
        adminA.id,
      ]);
    });
  });

  describe('POST /api/users', () => {
    it('lets an admin create every role and lowercases the email', async () => {
      const admin = await registerOrg('Acme');
      for (const role of ['ADMIN', 'MANAGER', 'AGENT', 'CUSTOMER'] as const) {
        const res = await post(
          admin,
          '/api/users',
          newUserBody(role, `Mixed.${role}@X.example`),
        ).expect(201);
        expect(res.body).toMatchObject({
          role,
          email: `mixed.${role.toLowerCase()}@x.example`,
          isActive: true,
        });
      }
    });

    it('lets a manager create only agents and customers', async () => {
      const admin = await registerOrg('Acme');
      const manager = await makeUser(admin, 'MANAGER');

      await post(
        manager,
        '/api/users',
        newUserBody('AGENT', 'a@x.example'),
      ).expect(201);
      await post(
        manager,
        '/api/users',
        newUserBody('CUSTOMER', 'c@x.example'),
      ).expect(201);
      await post(
        manager,
        '/api/users',
        newUserBody('MANAGER', 'm@x.example'),
      ).expect(403);
      await post(
        manager,
        '/api/users',
        newUserBody('ADMIN', 'z@x.example'),
      ).expect(403);
      expect(await prisma.user.count({ where: { email: 'z@x.example' } })).toBe(
        0,
      );
    });

    it('answers 409 for a duplicate email, even across orgs and cases', async () => {
      const adminA = await registerOrg('Alpha');
      const adminB = await registerOrg('Beta');
      await post(
        adminA,
        '/api/users',
        newUserBody('AGENT', 'dup@x.example'),
      ).expect(201);
      await post(
        adminA,
        '/api/users',
        newUserBody('AGENT', 'DUP@x.example'),
      ).expect(409);
      // Emails are globally unique
      await post(
        adminB,
        '/api/users',
        newUserBody('AGENT', 'dup@x.example'),
      ).expect(409);
    });

    it.each([
      ['invalid email', { email: 'nope' }],
      ['short password', { password: 'short' }],
      ['unknown role', { role: 'OWNER' }],
      ['empty first name', { firstName: '  ' }],
      ['missing last name', { lastName: undefined }],
    ])('answers 400 for %s', async (_n, override) => {
      const admin = await registerOrg('Acme');
      await post(admin, '/api/users', {
        ...newUserBody('AGENT'),
        ...override,
      }).expect(400);
    });

    it('creates a user who can sign in', async () => {
      const admin = await registerOrg('Acme');
      await post(admin, '/api/users', newUserBody('AGENT')).expect(201);
      await login('new@x.example', PASSWORD).expect(200);
    });
  });

  describe('GET /api/users filters and pagination', () => {
    it('walks pages with nextCursor without duplicates', async () => {
      const admin = await registerOrg('Acme');
      for (let i = 0; i < 4; i++) {
        await post(
          admin,
          '/api/users',
          newUserBody('AGENT', `p${i}@x.example`),
        ).expect(201);
      }
      // 5 users in total (admin + 4)

      const seen: string[] = [];
      const sizes: number[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 10; page++) {
        const url: string =
          '/api/users?limit=2' + (cursor ? `&cursor=${cursor}` : '');
        const res = await get(admin, url).expect(200);
        sizes.push(res.body.data.length);
        seen.push(...res.body.data.map((u: { id: string }) => u.id));
        cursor = res.body.nextCursor;
        if (cursor === null) break;
        expect(res.body.data.at(-1).id).toBe(cursor);
      }

      expect(sizes).toEqual([2, 2, 1]);
      expect(cursor).toBeNull();
      expect(new Set(seen).size).toBe(5);
      expect([...seen].sort()).toEqual(seen); // stable ascending id order
    });

    it('returns a null cursor when the last page is exactly full', async () => {
      const admin = await registerOrg('Acme');
      await makeUser(admin, 'AGENT');
      const res = await get(admin, '/api/users?limit=2').expect(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.nextCursor).toBeNull();
    });

    it('defaults to 20 rows per page', async () => {
      const admin = await registerOrg('Acme');
      const org = await prisma.user.findUniqueOrThrow({
        where: { id: admin.id },
        select: { organizationId: true },
      });
      await prisma.user.createMany({
        data: Array.from({ length: 21 }, (_, i) => ({
          email: `bulk${i}@x.example`,
          firstName: 'Bulk',
          lastName: 'User',
          role: 'CUSTOMER' as const,
          passwordHash: 'x',
          organizationId: org.organizationId,
        })),
      });
      const res = await get(admin, '/api/users').expect(200);
      expect(res.body.data).toHaveLength(20);
      expect(res.body.nextCursor).toEqual(expect.any(String));
    });

    it.each(['0', '101', 'abc', '1.5'])(
      'answers 400 for limit=%s',
      async (l) => {
        const admin = await registerOrg('Acme');
        await get(admin, `/api/users?limit=${l}`).expect(400);
      },
    );

    it('answers 400 for a bad cursor, role or isActive', async () => {
      const admin = await registerOrg('Acme');
      await get(admin, '/api/users?cursor=nope').expect(400);
      await get(admin, '/api/users?role=OWNER').expect(400);
      await get(admin, '/api/users?isActive=maybe').expect(400);
    });

    it('filters by role', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      await makeUser(admin, 'CUSTOMER');
      const res = await get(admin, '/api/users?role=AGENT').expect(200);
      expect(res.body.data.map((u: { id: string }) => u.id)).toEqual([
        agent.id,
      ]);
    });

    it('filters by isActive', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );

      const inactive = await get(admin, '/api/users?isActive=false').expect(
        200,
      );
      expect(inactive.body.data.map((u: { id: string }) => u.id)).toEqual([
        agent.id,
      ]);
      const active = await get(admin, '/api/users?isActive=true').expect(200);
      expect(active.body.data.map((u: { id: string }) => u.id)).toEqual([
        admin.id,
      ]);
    });

    it('searches email, first and last name, case-insensitively', async () => {
      const admin = await registerOrg('Acme');
      const grace = await makeUser(admin, 'AGENT', {
        firstName: 'Grace',
        lastName: 'Hopper',
        email: 'g.hopper@navy.example',
      });
      const linus = await makeUser(admin, 'AGENT', {
        firstName: 'Linus',
        lastName: 'Torvalds',
        email: 'linus@kernel.example',
      });
      const ids = async (q: string) =>
        (await get(admin, `/api/users?search=${q}`).expect(200)).body.data.map(
          (u: { id: string }) => u.id,
        );

      expect(await ids('GRACE')).toEqual([grace.id]);
      expect(await ids('hOPP')).toEqual([grace.id]);
      expect(await ids('NAVY.example')).toEqual([grace.id]);
      expect(await ids('torvalds')).toEqual([linus.id]);
      expect(await ids('kernel')).toEqual([linus.id]);
      expect(await ids('nomatchatall')).toEqual([]);
    });

    it('combines search, role and pagination', async () => {
      const admin = await registerOrg('Acme');
      for (let i = 0; i < 3; i++) {
        await makeUser(admin, 'AGENT', { firstName: 'Zed' });
      }
      await makeUser(admin, 'CUSTOMER', { firstName: 'Zed' });

      const first = await get(
        admin,
        '/api/users?search=zed&role=AGENT&limit=2',
      ).expect(200);
      expect(first.body.data).toHaveLength(2);
      const second = await get(
        admin,
        `/api/users?search=zed&role=AGENT&limit=2&cursor=${first.body.nextCursor}`,
      ).expect(200);
      expect(second.body.data).toHaveLength(1);
      expect(second.body.nextCursor).toBeNull();
    });
  });

  describe('PATCH /api/users/:id', () => {
    it('lets an admin update names, role and active flag', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      const res = await patch(admin, `/api/users/${agent.id}`, {
        firstName: 'Renamed',
        lastName: 'Person',
        role: 'MANAGER',
        isActive: true,
      }).expect(200);
      expect(res.body).toMatchObject({
        id: agent.id,
        firstName: 'Renamed',
        lastName: 'Person',
        role: 'MANAGER',
      });
    });

    it('rejects an empty body, unknown keys and bad values with 400', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      const url = `/api/users/${agent.id}`;
      await patch(admin, url, {}).expect(400);
      await patch(admin, url, { email: 'new@x.example' }).expect(400);
      await patch(admin, url, { firstName: 'A', passwordHash: 'x' }).expect(
        400,
      );
      await patch(admin, url, { organizationId: UNKNOWN_ID }).expect(400);
      await patch(admin, url, { role: 'OWNER' }).expect(400);
      await patch(admin, url, { isActive: 'false' }).expect(400);
      await patch(admin, url, { firstName: '' }).expect(400);
      await patch(admin, '/api/users/not-a-uuid', { firstName: 'A' }).expect(
        400,
      );
    });

    it('answers 404 for an unknown user', async () => {
      const admin = await registerOrg('Acme');
      await patch(admin, `/api/users/${UNKNOWN_ID}`, { firstName: 'A' }).expect(
        404,
      );
    });

    it('stops an admin changing their own role or deactivating themselves', async () => {
      const admin = await registerOrg('Acme');
      await makeUser(admin, 'ADMIN');
      const url = `/api/users/${admin.id}`;
      await patch(admin, url, { role: 'AGENT' }).expect(400);
      await patch(admin, url, { role: 'ADMIN' }).expect(400);
      await patch(admin, url, { isActive: false }).expect(400);
      await patch(admin, url, { isActive: true }).expect(400);
      // Renaming yourself through this endpoint is fine for an admin
      await patch(admin, url, { firstName: 'Me' }).expect(200);

      const row = await prisma.user.findUniqueOrThrow({
        where: { id: admin.id },
      });
      expect(row).toMatchObject({ role: 'ADMIN', isActive: true });
    });

    it('lets one admin demote another while keeping an active admin', async () => {
      const adminA = await registerOrg('Acme');
      const adminB = await makeUser(adminA, 'ADMIN');
      await patch(adminA, `/api/users/${adminB.id}`, { role: 'AGENT' }).expect(
        200,
      );
      await patch(adminA, `/api/users/${adminB.id}`, { role: 'ADMIN' }).expect(
        200,
      );
      await patch(adminA, `/api/users/${adminB.id}`, {
        isActive: false,
      }).expect(200);
      const count = await prisma.user.count({
        where: { role: 'ADMIN', isActive: true },
      });
      expect(count).toBe(1);
    });

    // The "at least one active admin" check (409) can't be triggered through the
    // API: only an ADMIN may demote/deactivate an ADMIN, the actor is always an
    // active admin (inactive users are rejected by the guard), and the actor
    // can't change themself. So the actor always survives. We instead verify
    // the invariant holds under mutual demotion attempts.
    it('never leaves an organization without an active admin', async () => {
      const adminA = await registerOrg('Acme');
      const adminB = await makeUser(adminA, 'ADMIN');

      const results = await Promise.all([
        patch(adminA, `/api/users/${adminB.id}`, { role: 'AGENT' }),
        patch(adminB, `/api/users/${adminA.id}`, { role: 'AGENT' }),
      ]);
      for (const r of results) expect([200, 401, 403, 409]).toContain(r.status);
      expect(
        await prisma.user.count({ where: { role: 'ADMIN', isActive: true } }),
      ).toBeGreaterThanOrEqual(1);
    });

    describe('as a manager', () => {
      it('can update agents and customers', async () => {
        const admin = await registerOrg('Acme');
        const manager = await makeUser(admin, 'MANAGER');
        const agent = await makeUser(admin, 'AGENT');
        const customer = await makeUser(admin, 'CUSTOMER');

        await patch(manager, `/api/users/${agent.id}`, {
          firstName: 'Ok',
        }).expect(200);
        await patch(manager, `/api/users/${customer.id}`, {
          role: 'AGENT',
        }).expect(200);
        await patch(manager, `/api/users/${agent.id}`, {
          isActive: false,
        }).expect(200);
      });

      it('cannot touch admins or other managers', async () => {
        const admin = await registerOrg('Acme');
        const manager = await makeUser(admin, 'MANAGER');
        const manager2 = await makeUser(admin, 'MANAGER');

        await patch(manager, `/api/users/${admin.id}`, {
          firstName: 'X',
        }).expect(403);
        await patch(manager, `/api/users/${admin.id}`, {
          isActive: false,
        }).expect(403);
        await patch(manager, `/api/users/${manager2.id}`, {
          firstName: 'X',
        }).expect(403);
        await get(admin, '/api/users?isActive=false').expect(200);
        expect(await prisma.user.count({ where: { isActive: false } })).toBe(0);
      });

      it('cannot promote anyone to manager or admin', async () => {
        const admin = await registerOrg('Acme');
        const manager = await makeUser(admin, 'MANAGER');
        const agent = await makeUser(admin, 'AGENT');
        await patch(manager, `/api/users/${agent.id}`, {
          role: 'MANAGER',
        }).expect(403);
        await patch(manager, `/api/users/${agent.id}`, {
          role: 'ADMIN',
        }).expect(403);
        const row = await prisma.user.findUniqueOrThrow({
          where: { id: agent.id },
        });
        expect(row.role).toBe('AGENT');
      });

      it('cannot change their own role or active flag (400)', async () => {
        const admin = await registerOrg('Acme');
        const manager = await makeUser(admin, 'MANAGER');
        await patch(manager, `/api/users/${manager.id}`, {
          role: 'ADMIN',
        }).expect(400);
        await patch(manager, `/api/users/${manager.id}`, {
          isActive: false,
        }).expect(400);
      });
    });
  });

  describe('deactivation effects', () => {
    it('revokes refresh tokens and blocks the access token and login', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      // A second session
      const second = cookieOf(await login(agent.email, PASSWORD).expect(200));

      await get(agent, '/api/auth/me').expect(200);
      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', agent.cookie)
        .expect(401);
      await http().post('/api/auth/refresh').set('Cookie', second).expect(401);
      expect(
        await prisma.refreshToken.count({
          where: { userId: agent.id, revokedAt: null },
        }),
      ).toBe(0);

      await get(agent, '/api/auth/me').expect(401);
      await get(agent, `/api/users/${agent.id}`).expect(401);
      await login(agent.email, PASSWORD).expect(401);
    });

    it('does not revoke other users sessions', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      const other = await makeUser(admin, 'AGENT');
      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', other.cookie)
        .expect(200);
    });

    it('lets an admin reactivate a user who can then sign in', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );
      await patch(admin, `/api/users/${agent.id}`, { isActive: true }).expect(
        200,
      );
      await login(agent.email, PASSWORD).expect(200);
    });

    it('applies a role change to an existing access token immediately', async () => {
      const admin = await registerOrg('Acme');
      const manager = await makeUser(admin, 'MANAGER');
      await get(manager, '/api/users').expect(200);
      await patch(admin, `/api/users/${manager.id}`, { role: 'AGENT' }).expect(
        200,
      );
      await get(manager, '/api/users').expect(403);
    });

    it('does not revoke tokens on a plain rename', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      await patch(admin, `/api/users/${agent.id}`, { firstName: 'New' }).expect(
        200,
      );
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', agent.cookie)
        .expect(200);
    });
  });

  describe('PATCH /api/users/me', () => {
    it('lets any role update their own names', async () => {
      const admin = await registerOrg('Acme');
      for (const role of ['MANAGER', 'AGENT', 'CUSTOMER'] as const) {
        const user = await makeUser(admin, role);
        const res = await patch(user, '/api/users/me', {
          firstName: 'Mine',
          lastName: role,
        }).expect(200);
        expect(res.body).toMatchObject({
          id: user.id,
          firstName: 'Mine',
          lastName: role,
          role,
        });
      }
    });

    it('is routed before /:id (not treated as an invalid uuid)', async () => {
      const admin = await registerOrg('Acme');
      const res = await patch(admin, '/api/users/me', { firstName: 'Zoe' });
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(admin.id);
    });

    it('rejects unknown keys, role changes and empty bodies', async () => {
      const agent = await makeUser(await registerOrg('Acme'), 'AGENT');
      await patch(agent, '/api/users/me', { role: 'ADMIN' }).expect(400);
      await patch(agent, '/api/users/me', { isActive: true }).expect(400);
      await patch(agent, '/api/users/me', { email: 'e@x.example' }).expect(400);
      await patch(agent, '/api/users/me', {}).expect(400);
      await patch(agent, '/api/users/me', { firstName: '' }).expect(400);
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: agent.id },
      });
      expect(row.role).toBe('AGENT');
    });
  });

  describe('POST /api/users/me/password', () => {
    const NEW_PASSWORD = 'a brand new passphrase';

    it('changes the password and signs out every session', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      const second = cookieOf(await login(agent.email, PASSWORD).expect(200));

      const res = await post(agent, '/api/users/me/password', {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      expect(res.body).toEqual({});

      await login(agent.email, PASSWORD).expect(401);
      await login(agent.email, NEW_PASSWORD).expect(200);

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', agent.cookie)
        .expect(401);
      await http().post('/api/auth/refresh').set('Cookie', second).expect(401);
    });

    it('answers 401 for a wrong current password and changes nothing', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      await post(agent, '/api/users/me/password', {
        currentPassword: 'not my password',
        newPassword: NEW_PASSWORD,
      }).expect(401);
      await login(agent.email, PASSWORD).expect(200);
      await login(agent.email, NEW_PASSWORD).expect(401);
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', agent.cookie)
        .expect(200);
    });

    it('answers 400 for a short new password or missing fields', async () => {
      const agent = await makeUser(await registerOrg('Acme'), 'AGENT');
      await post(agent, '/api/users/me/password', {
        currentPassword: PASSWORD,
        newPassword: 'short',
      }).expect(400);
      await post(agent, '/api/users/me/password', {
        newPassword: NEW_PASSWORD,
      }).expect(400);
      await post(agent, '/api/users/me/password', {
        currentPassword: PASSWORD,
      }).expect(400);
    });

    it('only affects the caller', async () => {
      const admin = await registerOrg('Acme');
      const agent = await makeUser(admin, 'AGENT');
      await post(admin, '/api/users/me/password', {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      await login(agent.email, PASSWORD).expect(200);
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', agent.cookie)
        .expect(200);
    });
  });

  it('exposes /me/password only as POST (route not captured by /:id)', async () => {
    const admin = await registerOrg('Acme');
    const res = await http().get('/api/users/me').set(auth(admin));
    // "me" is not a uuid, so GET /:id rejects it: there is no GET /me route
    expect(res.status).toBe(400);
  });
});
