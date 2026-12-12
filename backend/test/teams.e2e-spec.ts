import { UNKNOWN_ID, useApp, type Session } from './support/harness.js';

describe('Teams (e2e)', () => {
  const { http, prisma, registerOrg, makeUser, get, post, patch, put, del } =
    useApp();

  let admin: Session;
  let manager: Session;
  let agent: Session;
  let customer: Session;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    manager = await makeUser(admin, 'MANAGER');
    agent = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
  });

  const createTeam = async (s: Session, name = 'Billing') =>
    (
      await post(s, '/api/teams', { name, description: 'About money' }).expect(
        201,
      )
    ).body;

  it('answers 401 without a token', async () => {
    await http().get('/api/teams').expect(401);
    await http().get(`/api/teams/${UNKNOWN_ID}`).expect(401);
    await http().post('/api/teams').send({ name: 'Nope' }).expect(401);
    await http()
      .patch(`/api/teams/${UNKNOWN_ID}`)
      .send({ name: 'x' })
      .expect(401);
    await http().delete(`/api/teams/${UNKNOWN_ID}`).expect(401);
    await http()
      .put(`/api/teams/${UNKNOWN_ID}/members/${UNKNOWN_ID}`)
      .expect(401);
  });

  describe('CRUD', () => {
    it('lets admins and managers create, read, update and delete', async () => {
      const created = await createTeam(manager);
      expect(created).toMatchObject({
        name: 'Billing',
        description: 'About money',
        memberCount: 0,
      });

      const one = await get(admin, `/api/teams/${created.id}`).expect(200);
      expect(one.body).toMatchObject({ id: created.id, members: [] });

      const updated = await patch(admin, `/api/teams/${created.id}`, {
        name: 'Payments',
        description: '',
      }).expect(200);
      expect(updated.body).toMatchObject({
        name: 'Payments',
        description: null,
      });

      await del(manager, `/api/teams/${created.id}`).expect(204);
      await get(admin, `/api/teams/${created.id}`).expect(404);
    });

    it('stores an empty description as null and trims the name', async () => {
      const res = await post(admin, '/api/teams', {
        name: '  Sales  ',
        description: '   ',
      }).expect(201);
      expect(res.body).toMatchObject({ name: 'Sales', description: null });
    });

    it('lists teams of the organization sorted by name', async () => {
      await createTeam(admin, 'Zeta');
      await createTeam(admin, 'Alpha');
      const res = await get(agent, '/api/teams').expect(200);
      expect(res.body.map((t: { name: string }) => t.name)).toEqual([
        'Alpha',
        'Zeta',
      ]);
    });

    it('validates bodies and ids with 400', async () => {
      await post(admin, '/api/teams', {}).expect(400);
      await post(admin, '/api/teams', { name: 'a' }).expect(400);
      await post(admin, '/api/teams', { name: 'x'.repeat(61) }).expect(400);
      await post(admin, '/api/teams', {
        name: 'Ok',
        description: 'x'.repeat(501),
      }).expect(400);
      const team = await createTeam(admin);
      await patch(admin, `/api/teams/${team.id}`, {}).expect(400);
      await patch(admin, `/api/teams/${team.id}`, { bogus: 1 }).expect(400);
      await get(admin, '/api/teams/not-a-uuid').expect(400);
      await put(admin, `/api/teams/${team.id}/members/not-a-uuid`).expect(400);
    });
  });

  describe('name uniqueness', () => {
    it('answers 409 for a duplicate name in the same organization', async () => {
      await createTeam(admin, 'Billing');
      await post(manager, '/api/teams', { name: 'Billing' }).expect(409);
    });

    it('answers 409 when renaming onto an existing name', async () => {
      await createTeam(admin, 'Billing');
      const other = await createTeam(admin, 'Support');
      await patch(admin, `/api/teams/${other.id}`, { name: 'Billing' }).expect(
        409,
      );
    });

    it('allows the same name in another organization', async () => {
      await createTeam(admin, 'Billing');
      const otherAdmin = await registerOrg('Globex');
      await post(otherAdmin, '/api/teams', { name: 'Billing' }).expect(201);
    });
  });

  describe('roles', () => {
    it('lets agents list and read but not mutate', async () => {
      const team = await createTeam(admin);
      await get(agent, '/api/teams').expect(200);
      await get(agent, `/api/teams/${team.id}`).expect(200);
      await post(agent, '/api/teams', { name: 'Mine' }).expect(403);
      await patch(agent, `/api/teams/${team.id}`, { name: 'Mine' }).expect(403);
      await del(agent, `/api/teams/${team.id}`).expect(403);
      await put(agent, `/api/teams/${team.id}/members/${agent.id}`).expect(403);
      await del(agent, `/api/teams/${team.id}/members/${agent.id}`).expect(403);
    });

    it('answers 403 to customers on every route', async () => {
      const team = await createTeam(admin);
      await get(customer, '/api/teams').expect(403);
      await get(customer, `/api/teams/${team.id}`).expect(403);
      await post(customer, '/api/teams', { name: 'Mine' }).expect(403);
    });
  });

  describe('members', () => {
    it('adds members idempotently and reports memberCount and members', async () => {
      const team = await createTeam(admin);
      await put(manager, `/api/teams/${team.id}/members/${agent.id}`).expect(
        204,
      );
      await put(manager, `/api/teams/${team.id}/members/${agent.id}`).expect(
        204,
      );
      await put(manager, `/api/teams/${team.id}/members/${manager.id}`).expect(
        204,
      );

      const one = await get(agent, `/api/teams/${team.id}`).expect(200);
      expect(one.body.memberCount).toBe(2);
      expect(one.body.members.map((m: { id: string }) => m.id)).toEqual([
        agent.id,
        manager.id,
      ]);
      expect(one.body.members[0]).toMatchObject({
        role: 'AGENT',
        isActive: true,
      });

      const list = await get(agent, '/api/teams').expect(200);
      expect(list.body[0].memberCount).toBe(2);
    });

    it('rejects customers with 400', async () => {
      const team = await createTeam(admin);
      await put(admin, `/api/teams/${team.id}/members/${customer.id}`).expect(
        400,
      );
    });

    it('rejects inactive users with 400', async () => {
      const team = await createTeam(admin);
      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );
      await put(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(400);
    });

    it('answers 404 for unknown team or user', async () => {
      const team = await createTeam(admin);
      await put(admin, `/api/teams/${UNKNOWN_ID}/members/${agent.id}`).expect(
        404,
      );
      await put(admin, `/api/teams/${team.id}/members/${UNKNOWN_ID}`).expect(
        404,
      );
    });

    it('removes a member, and 404s when removing a non-member', async () => {
      const team = await createTeam(admin);
      await put(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(204);
      await del(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(204);
      const one = await get(admin, `/api/teams/${team.id}`).expect(200);
      expect(one.body.memberCount).toBe(0);
      await del(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(404);
    });

    it('removes a member from teams when demoted to CUSTOMER', async () => {
      const a = await createTeam(admin, 'Team A');
      const b = await createTeam(admin, 'Team B');
      await put(admin, `/api/teams/${a.id}/members/${agent.id}`).expect(204);
      await put(admin, `/api/teams/${b.id}/members/${agent.id}`).expect(204);
      await put(admin, `/api/teams/${b.id}/members/${manager.id}`).expect(204);

      await patch(admin, `/api/users/${agent.id}`, { role: 'CUSTOMER' }).expect(
        200,
      );

      expect((await get(admin, `/api/teams/${a.id}`)).body.memberCount).toBe(0);
      const bAfter = (await get(admin, `/api/teams/${b.id}`)).body;
      expect(bAfter.members.map((m: { id: string }) => m.id)).toEqual([
        manager.id,
      ]);
    });
  });

  describe('cross-organization access', () => {
    it('answers 404 for read, update, delete and member operations', async () => {
      const team = await createTeam(admin);
      await put(admin, `/api/teams/${team.id}/members/${agent.id}`).expect(204);
      const otherAdmin = await registerOrg('Globex');
      const otherAgent = await makeUser(otherAdmin, 'AGENT');

      await get(otherAdmin, `/api/teams/${team.id}`).expect(404);
      await patch(otherAdmin, `/api/teams/${team.id}`, {
        name: 'Hijack',
      }).expect(404);
      await del(otherAdmin, `/api/teams/${team.id}`).expect(404);
      await put(
        otherAdmin,
        `/api/teams/${team.id}/members/${otherAgent.id}`,
      ).expect(404);
      await del(otherAdmin, `/api/teams/${team.id}/members/${agent.id}`).expect(
        404,
      );
      // A team of mine, but a user from another organization
      const mine = await post(otherAdmin, '/api/teams', { name: 'Mine' });
      await put(
        otherAdmin,
        `/api/teams/${mine.body.id}/members/${agent.id}`,
      ).expect(404);

      expect((await get(admin, '/api/teams')).body).toHaveLength(1);
      expect((await get(otherAdmin, '/api/teams')).body).toHaveLength(1);
      expect((await get(admin, `/api/teams/${team.id}`)).body.memberCount).toBe(
        1,
      );
    });
  });

  it('sets ticket.team to null when a referenced team is deleted', async () => {
    const team = await createTeam(admin);
    const ticket = await post(customer, '/api/tickets', {
      subject: 'Help me',
      description: 'Please',
    }).expect(201);
    await patch(admin, `/api/tickets/${ticket.body.id}`, {
      teamId: team.id,
    }).expect(200);

    await del(admin, `/api/teams/${team.id}`).expect(204);

    const after = await get(admin, `/api/tickets/${ticket.body.id}`).expect(
      200,
    );
    expect(after.body.team).toBeNull();
    const row = await prisma().ticket.findUniqueOrThrow({
      where: { id: ticket.body.id },
    });
    expect(row.teamId).toBeNull();
  });
});
