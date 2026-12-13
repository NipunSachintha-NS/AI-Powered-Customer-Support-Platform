import { eventually } from './support/eventually.js';
import {
  PASSWORD,
  UNKNOWN_ID,
  useApp,
  type Session,
} from './support/harness.js';

interface Entry {
  id: string;
  action: string;
  actor: { id: string; name: string; email: string } | null;
  target: { type: string; id: string; label: string } | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

describe('Audit log (e2e)', () => {
  const { http, prisma, registerOrg, makeUser, get, post, patch, put, del } =
    useApp();

  let admin: Session;
  let manager: Session;
  let agent: Session;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    manager = await makeUser(admin, 'MANAGER');
    agent = await makeUser(admin, 'AGENT');
  });

  /** Entries visible to `as`, newest first. */
  const logs = async (query = '', as: Session = admin): Promise<Entry[]> =>
    (await get(as, `/api/audit-logs${query}`).expect(200)).body.data;

  const byAction = (action: string, as: Session = admin) =>
    logs(`?action=${action}`, as);

  const cookieOf = (res: { headers: Record<string, unknown> }): string => {
    const header = res.headers['set-cookie'] as string[] | undefined;
    const line = header?.find((c) => c.startsWith('refresh_token='));
    if (!line) throw new Error('refresh_token cookie not set');
    return line.split(';')[0]!;
  };

  const login = (email: string, password = PASSWORD) =>
    http().post('/api/auth/login').send({ email, password });

  describe('access', () => {
    it('is readable by admins only', async () => {
      const customer = await makeUser(admin, 'CUSTOMER');
      await get(admin, '/api/audit-logs').expect(200);
      for (const s of [manager, agent, customer]) {
        await get(s, '/api/audit-logs').expect(403);
      }
      await http().get('/api/audit-logs').expect(401);
    });

    it('keeps organizations apart', async () => {
      const adminB = await registerOrg('Globex');
      const agentB = await makeUser(adminB, 'AGENT');

      const seenByB = await logs('', adminB);
      const emails = seenByB.map((e) => e.actor?.email ?? e.target?.label);
      expect(emails).not.toContain(admin.email);
      expect(emails).not.toContain(agent.email);
      expect(seenByB.length).toBeGreaterThan(0);

      expect(await logs(`?actorId=${admin.id}`, adminB)).toEqual([]);
      expect(await logs(`?targetId=${agent.id}`, adminB)).toEqual([]);
      // And the other way round
      expect(await logs(`?targetId=${agentB.id}`)).toEqual([]);
    });
  });

  describe('sign-in', () => {
    it('records the organization on register', async () => {
      const [entry] = await byAction('ORGANIZATION_CREATED');
      expect(entry).toMatchObject({
        actor: { id: admin.id, email: admin.email },
        target: { type: 'ORGANIZATION', label: 'Acme' },
      });
    });

    it('records a login with the client IP and user agent', async () => {
      await login(agent.email).set('User-Agent', 'audit-test/1.0').expect(200);
      const [entry] = await byAction(`LOGIN_SUCCEEDED&actorId=${agent.id}`);
      expect(entry).toMatchObject({
        actor: { id: agent.id, email: agent.email },
        target: { type: 'USER', id: agent.id, label: agent.email },
        userAgent: 'audit-test/1.0',
      });
      expect(entry!.ipAddress).toEqual(expect.any(String));
    });

    it('records a failed login for a known email with the reason', async () => {
      await login(agent.email, 'not the password').expect(401);
      await eventually(async () => {
        const [entry] = await byAction('LOGIN_FAILED');
        expect(entry).toMatchObject({
          actor: null,
          target: { type: 'USER', id: agent.id, label: agent.email },
          metadata: { reason: 'password' },
        });
      });
    });

    it('records a failed login for a deactivated user as inactive', async () => {
      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );
      await login(agent.email).expect(401);
      await eventually(async () => {
        const [entry] = await byAction('LOGIN_FAILED');
        expect(entry).toMatchObject({
          actor: null,
          target: { id: agent.id },
          metadata: { reason: 'inactive' },
        });
      });
    });

    it('records nothing for an unknown email', async () => {
      await login('ghost@x.example').expect(401);
      // A later failure for a known email proves the writes had time to land
      await login(manager.email, 'not the password').expect(401);
      await eventually(async () => {
        expect(await byAction('LOGIN_FAILED')).toHaveLength(1);
      });
      expect(
        await prisma().auditLog.count({ where: { action: 'LOGIN_FAILED' } }),
      ).toBe(1);
    });

    it('records a spent refresh token replayed after the grace window', async () => {
      const first = cookieOf(await login(agent.email).expect(200));
      await http().post('/api/auth/refresh').set('Cookie', first).expect(200);
      await prisma().refreshToken.updateMany({
        where: { usedAt: { not: null } },
        data: { usedAt: new Date(Date.now() - 60_000) },
      });
      await http().post('/api/auth/refresh').set('Cookie', first).expect(401);

      const entries = await byAction('SESSION_REUSE_DETECTED');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        actor: null,
        target: { type: 'USER', id: agent.id, label: agent.email },
      });
    });
  });

  describe('users', () => {
    it('records user creation with the role', async () => {
      const [entry] = await byAction(`USER_CREATED&targetId=${agent.id}`);
      expect(entry).toMatchObject({
        actor: { id: admin.id },
        target: { type: 'USER', id: agent.id, label: agent.email },
        metadata: { role: 'AGENT' },
      });
    });

    it('records role changes, deactivation and reactivation', async () => {
      const customer = await makeUser(admin, 'CUSTOMER');
      await patch(admin, `/api/users/${customer.id}`, { role: 'AGENT' }).expect(
        200,
      );
      expect((await byAction('USER_ROLE_CHANGED'))[0]).toMatchObject({
        actor: { id: admin.id },
        target: { id: customer.id },
        metadata: { from: 'CUSTOMER', to: 'AGENT' },
      });

      await patch(admin, `/api/users/${customer.id}`, {
        isActive: false,
      }).expect(200);
      expect((await byAction('USER_DEACTIVATED'))[0]).toMatchObject({
        target: { id: customer.id },
        metadata: { ticketsReleased: 0 },
      });

      await patch(admin, `/api/users/${customer.id}`, {
        isActive: true,
      }).expect(200);
      expect(await byAction('USER_REACTIVATED')).toHaveLength(1);
    });

    it('counts the tickets released when deactivating', async () => {
      const customer = await makeUser(admin, 'CUSTOMER');
      const ticket = await post(customer, '/api/tickets', {
        subject: 'Help me',
        description: 'Please',
      }).expect(201);
      await patch(admin, `/api/tickets/${ticket.body.id}`, {
        assigneeId: agent.id,
      }).expect(200);

      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );
      const [entry] = await byAction('USER_DEACTIVATED');
      expect(entry!.metadata).toEqual({ ticketsReleased: 1 });
    });

    it('records a rename, and writes two entries for a rename plus role change', async () => {
      await patch(admin, `/api/users/${agent.id}`, { firstName: 'Zed' }).expect(
        200,
      );
      expect((await byAction('USER_UPDATED'))[0]!.metadata).toEqual({
        from: expect.stringMatching(/^Agent /),
        to: expect.stringMatching(/^Zed /),
      });

      await patch(admin, `/api/users/${agent.id}`, {
        firstName: 'Yan',
        role: 'MANAGER',
      }).expect(200);
      const forUser = await logs(`?targetId=${agent.id}&limit=100`);
      const latest = forUser.slice(0, 2).map((e) => e.action);
      expect(latest.sort()).toEqual(['USER_ROLE_CHANGED', 'USER_UPDATED']);
      expect(await byAction('USER_UPDATED')).toHaveLength(2);
    });

    it('logs a rename that waited on a deactivation as a rename only', async () => {
      // Another transaction deactivates the agent and holds the row lock
      let release!: () => void;
      let locked!: () => void;
      const held = new Promise<void>((r) => (release = r));
      const isLocked = new Promise<void>((r) => (locked = r));
      const deactivation = prisma().$transaction(
        async (tx) => {
          await tx.$executeRaw`
            UPDATE users SET is_active = false WHERE id = ${agent.id}::uuid`;
          locked();
          await held;
        },
        { timeout: 10_000 },
      );
      await isLocked;

      const rename = patch(manager, `/api/users/${agent.id}`, {
        firstName: 'Zed',
      }).then((res) => res);
      await eventually(async () => {
        const [row] = await prisma().$queryRaw<{ waiting: bigint }[]>`
          SELECT count(*) AS waiting FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND datname = current_database()`;
        expect(Number(row!.waiting)).toBeGreaterThan(0);
      }, 5_000);
      release();
      await deactivation;
      expect((await rename).status).toBe(200);

      // The rename saw the deactivated row: no second USER_DEACTIVATED
      // credited to the manager, and the rename itself is logged
      expect(await byAction('USER_DEACTIVATED')).toHaveLength(0);
      const [entry] = await byAction('USER_UPDATED');
      expect(entry).toMatchObject({
        actor: { id: manager.id },
        metadata: { to: expect.stringMatching(/^Zed /) },
      });
    });

    it('records a password change', async () => {
      await post(agent, '/api/users/me/password', {
        currentPassword: PASSWORD,
        newPassword: 'a brand new passphrase',
      }).expect(204);
      const [entry] = await byAction('PASSWORD_CHANGED');
      expect(entry).toMatchObject({
        actor: { id: agent.id },
        target: { type: 'USER', id: agent.id },
      });
    });

    it('writes nothing when the request fails', async () => {
      const before = await prisma().auditLog.count();
      await post(manager, '/api/users', {
        email: 'boss@x.example',
        firstName: 'Big',
        lastName: 'Boss',
        role: 'ADMIN',
        password: PASSWORD,
      }).expect(403);
      await patch(manager, `/api/users/${agent.id}`, {
        firstName: 'Nope',
        role: 'MANAGER',
      }).expect(403);
      await patch(admin, `/api/users/${UNKNOWN_ID}`, { firstName: 'X' }).expect(
        404,
      );
      expect(await prisma().auditLog.count()).toBe(before);
    });
  });

  describe('teams', () => {
    it('records create, rename, no-op update, members and delete', async () => {
      const team = (
        await post(manager, '/api/teams', {
          name: 'Billing',
          description: 'Money',
        }).expect(201)
      ).body;
      expect((await byAction('TEAM_CREATED'))[0]).toMatchObject({
        actor: { id: manager.id },
        target: { type: 'TEAM', id: team.id, label: 'Billing' },
      });

      await patch(admin, `/api/teams/${team.id}`, { name: 'Payments' }).expect(
        200,
      );
      expect((await byAction('TEAM_UPDATED'))[0]!.metadata).toEqual({
        name: { from: 'Billing', to: 'Payments' },
      });

      // Same values: nothing changed, nothing logged
      await patch(admin, `/api/teams/${team.id}`, {
        name: 'Payments',
        description: 'Money',
      }).expect(200);
      expect(await byAction('TEAM_UPDATED')).toHaveLength(1);

      await put(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(204);
      await put(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(204);
      const added = await byAction('TEAM_MEMBER_ADDED');
      expect(added).toHaveLength(1);
      expect(added[0]!.metadata).toEqual({
        member: { id: agent.id, name: expect.any(String), email: agent.email },
      });

      await del(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(204);
      expect(
        (await byAction('TEAM_MEMBER_REMOVED'))[0]!.metadata,
      ).toMatchObject({ member: { id: agent.id } });

      const customer = await makeUser(admin, 'CUSTOMER');
      const ticket = await post(customer, '/api/tickets', {
        subject: 'Help me',
        description: 'Please',
      }).expect(201);
      await patch(admin, `/api/tickets/${ticket.body.id}`, {
        teamId: team.id,
      }).expect(200);
      await del(admin, `/api/teams/${team.id}`).expect(204);
      expect((await byAction('TEAM_DELETED'))[0]).toMatchObject({
        target: { type: 'TEAM', id: team.id, label: 'Payments' },
        metadata: { ticketsUnrouted: 1 },
      });
    });

    it('writes nothing when a rename conflicts', async () => {
      await post(admin, '/api/teams', { name: 'Billing' }).expect(201);
      const other = (await post(admin, '/api/teams', { name: 'Sales' })).body;
      const before = await prisma().auditLog.count();
      await patch(admin, `/api/teams/${other.id}`, { name: 'Billing' }).expect(
        409,
      );
      expect(await prisma().auditLog.count()).toBe(before);
    });
  });

  describe('articles', () => {
    it('records publish, edits of published text, unpublish and delete', async () => {
      const draft = (
        await post(agent, '/api/articles', {
          title: 'Reset password',
          body: 'Step one',
        }).expect(201)
      ).body;
      const url = `/api/articles/${draft.id}`;

      // Draft edits are routine
      const edited = (
        await patch(agent, url, {
          version: draft.version,
          body: 'Step 1',
        }).expect(200)
      ).body;
      expect(await logs('?limit=100')).not.toContainEqual(
        expect.objectContaining({
          target: expect.objectContaining({ id: draft.id }),
        }),
      );

      const published = (
        await patch(manager, url, {
          version: edited.version,
          status: 'PUBLISHED',
        }).expect(200)
      ).body;
      expect((await byAction('ARTICLE_PUBLISHED'))[0]).toMatchObject({
        actor: { id: manager.id },
        target: { type: 'ARTICLE', id: draft.id, label: 'Reset password' },
      });

      const updated = (
        await patch(manager, url, {
          version: published.version,
          body: 'Step 1, then 2',
        }).expect(200)
      ).body;
      expect((await byAction('ARTICLE_UPDATED'))[0]!.metadata).toEqual({
        fields: ['body'],
      });

      await patch(manager, url, {
        version: updated.version,
        status: 'DRAFT',
      }).expect(200);
      expect(await byAction('ARTICLE_UNPUBLISHED')).toHaveLength(1);

      await del(manager, url).expect(204);
      expect((await byAction('ARTICLE_DELETED'))[0]).toMatchObject({
        target: { id: draft.id, label: 'Reset password' },
        metadata: { status: 'DRAFT' },
      });
    });

    it('records an article created as published', async () => {
      await post(manager, '/api/articles', {
        title: 'Shipping times',
        body: 'Two days',
        status: 'PUBLISHED',
      }).expect(201);
      expect(await byAction('ARTICLE_PUBLISHED')).toHaveLength(1);
    });
  });

  describe('filters and pagination', () => {
    it('filters by action, actor and target', async () => {
      const created = await byAction('USER_CREATED');
      expect(created).toHaveLength(2);
      expect(created.every((e) => e.action === 'USER_CREATED')).toBe(true);

      const byManager = await logs(`?actorId=${manager.id}`);
      expect(byManager.length).toBeGreaterThan(0);
      expect(byManager.every((e) => e.actor?.id === manager.id)).toBe(true);

      const forAgent = await logs(`?targetId=${agent.id}`);
      expect(forAgent.map((e) => e.action).sort()).toEqual([
        'LOGIN_SUCCEEDED',
        'USER_CREATED',
      ]);
    });

    it('filters by date range', async () => {
      const past = new Date(Date.now() - 3_600_000).toISOString();
      const future = new Date(Date.now() + 3_600_000).toISOString();
      const all = await logs();
      expect(all.length).toBeGreaterThan(0);

      expect(await logs(`?to=${encodeURIComponent(past)}`)).toEqual([]);
      expect(await logs(`?from=${encodeURIComponent(future)}`)).toEqual([]);
      expect(
        await logs(
          `?from=${encodeURIComponent(past)}&to=${encodeURIComponent(future)}`,
        ),
      ).toHaveLength(all.length);
    });

    it('answers 400 for from after to, bad actions and bad dates', async () => {
      const from = encodeURIComponent('2030-01-02T00:00:00Z');
      const to = encodeURIComponent('2030-01-01T00:00:00Z');
      await get(admin, `/api/audit-logs?from=${from}&to=${to}`).expect(400);
      await get(admin, '/api/audit-logs?action=NOPE').expect(400);
      await get(admin, '/api/audit-logs?from=yesterday').expect(400);
      await get(admin, '/api/audit-logs?limit=0').expect(400);
    });

    it('pages newest first without overlap', async () => {
      const all = await logs('?limit=100');
      expect(all.length).toBeGreaterThanOrEqual(5);
      expect([...all].sort((a, b) => b.id.localeCompare(a.id))).toEqual(all);

      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 20; page++) {
        const res: { body: { data: Entry[]; nextCursor: string | null } } =
          await get(
            admin,
            `/api/audit-logs?limit=2${cursor ? `&cursor=${cursor}` : ''}`,
          ).expect(200);
        expect(res.body.data.length).toBeLessThanOrEqual(2);
        seen.push(...res.body.data.map((e) => e.id));
        cursor = res.body.nextCursor;
        if (!cursor) break;
      }
      expect(cursor).toBeNull();
      expect(seen).toEqual(all.map((e) => e.id));
    });
  });

  describe('append-only', () => {
    it('rejects updates at the database level', async () => {
      await expect(
        prisma().$executeRaw`UPDATE audit_logs SET action = 'LOGIN_FAILED'`,
      ).rejects.toThrow(/append-only/);
    });
  });
});
