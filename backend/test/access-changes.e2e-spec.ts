import { useApp, type Session } from './support/harness.js';

/**
 * Deactivating or demoting someone races with work that references them:
 * tickets being assigned to them and team memberships being added. Whatever
 * order the requests land in, nothing may end up pointing at someone who
 * can no longer do the work.
 */
describe('Access changes racing other writes (e2e)', () => {
  const { registerOrg, makeUser, get, post, patch, put, del } = useApp();

  let admin: Session;
  let agent: Session;
  let customer: Session;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    agent = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
  });

  const openTicket = async (): Promise<string> => {
    const { body } = await post(admin, '/api/tickets', {
      subject: 'Race',
      description: 'Assign me',
      customerId: customer.id,
    }).expect(201);
    return body.id as string;
  };

  it('never leaves an open ticket with a deactivated assignee', async () => {
    for (let round = 0; round < 6; round++) {
      const ids = await Promise.all([1, 2, 3, 4].map(openTicket));

      const [deactivated, ...assigned] = await Promise.all([
        patch(admin, `/api/users/${agent.id}`, { isActive: false }),
        ...ids.map((id) =>
          patch(admin, `/api/tickets/${id}`, { assigneeId: agent.id }),
        ),
      ]);
      expect(deactivated.status).toBe(200);
      for (const res of assigned) expect([200, 400]).toContain(res.status);

      for (const id of ids) {
        const { body } = await get(admin, `/api/tickets/${id}`).expect(200);
        expect(body.assignee).toBeNull();
      }
      await patch(admin, `/api/users/${agent.id}`, { isActive: true }).expect(
        200,
      );
    }
  });

  it('never leaves a customer in a team', async () => {
    const teams = await Promise.all(
      [1, 2, 3].map(
        async (n) =>
          (await post(admin, '/api/teams', { name: `Team ${n}` }).expect(201))
            .body.id as string,
      ),
    );

    for (let round = 0; round < 6; round++) {
      const [demoted, ...added] = await Promise.all([
        patch(admin, `/api/users/${agent.id}`, { role: 'CUSTOMER' }),
        ...teams.map((teamId) =>
          put(admin, `/api/teams/${teamId}/members/${agent.id}`),
        ),
      ]);
      expect(demoted.status).toBe(200);
      for (const res of added) expect([204, 400]).toContain(res.status);

      for (const teamId of teams) {
        const { body } = await get(admin, `/api/teams/${teamId}`).expect(200);
        expect(body.members).toHaveLength(0);
      }
      await patch(admin, `/api/users/${agent.id}`, { role: 'AGENT' }).expect(
        200,
      );
    }
  });

  it('records the team on its tickets history when the team is deleted', async () => {
    const { body: team } = await post(admin, '/api/teams', {
      name: 'Billing',
    }).expect(201);
    const open = await openTicket();
    const closed = await openTicket();
    for (const id of [open, closed]) {
      await patch(admin, `/api/tickets/${id}`, { teamId: team.id }).expect(200);
    }
    await patch(admin, `/api/tickets/${closed}`, { status: 'CLOSED' }).expect(
      200,
    );

    await del(admin, `/api/teams/${team.id}`).expect(204);

    for (const id of [open, closed]) {
      const { body } = await get(admin, `/api/tickets/${id}`).expect(200);
      expect(body.team).toBeNull();
      expect(body.events.at(-1)).toMatchObject({
        type: 'TEAM_CHANGED',
        fromValue: 'Billing',
        toValue: null,
        actor: { id: admin.id },
      });
    }
    await del(admin, `/api/teams/${team.id}`).expect(404);
  });
});
