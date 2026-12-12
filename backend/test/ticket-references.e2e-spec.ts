import { useApp, type Session } from './support/harness.js';

/**
 * A ticket's customer, assignee and team are checked and locked inside the
 * same transaction that writes the ticket, so a concurrent change to one of
 * them gives a clean 4xx instead of a 500 or a dangling reference.
 */
describe('Ticket references under concurrency (e2e)', () => {
  const { registerOrg, makeUser, get, post, patch, del } = useApp();

  let admin: Session;
  let customer: Session;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    customer = await makeUser(admin, 'CUSTOMER');
  });

  const newTeam = async (name: string): Promise<string> => {
    const { body } = await post(admin, '/api/teams', { name }).expect(201);
    return body.id as string;
  };

  it('never fails with a 500 when a team is deleted while tickets use it', async () => {
    for (let round = 0; round < 5; round++) {
      const teamId = await newTeam(`Billing ${round}`);
      const existing = await post(admin, '/api/tickets', {
        subject: 'Move me',
        description: 'Please',
        customerId: customer.id,
      }).expect(201);

      const [created, moved, deleted] = await Promise.all([
        post(admin, '/api/tickets', {
          subject: 'Race',
          description: 'Team may vanish',
          customerId: customer.id,
          teamId,
        }),
        patch(admin, `/api/tickets/${existing.body.id}`, { teamId }),
        del(admin, `/api/teams/${teamId}`),
      ]);

      expect(deleted.status).toBe(204);
      // Either the ticket write went first (and the team was then removed
      // from it) or the delete went first and the write was refused
      expect([201, 400]).toContain(created.status);
      expect([200, 400]).toContain(moved.status);

      for (const id of [created.body.id, existing.body.id].filter(Boolean)) {
        const { body } = await get(admin, `/api/tickets/${id}`).expect(200);
        expect(body.team).toBeNull();
      }
    }
  });

  it('numbers concurrent tickets without gaps or duplicates', async () => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        post(admin, '/api/tickets', {
          subject: 'Parallel',
          description: 'At once',
          customerId: customer.id,
        }),
      ),
    );
    const numbers = responses
      .map((r) => {
        expect(r.status).toBe(201);
        return r.body.number as number;
      })
      .sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('answers 409 to the agent who loses a pickup race', async () => {
    const first = await makeUser(admin, 'AGENT');
    const second = await makeUser(admin, 'AGENT');
    const { body: ticket } = await post(admin, '/api/tickets', {
      subject: 'Who takes it',
      description: 'Only one of you',
      customerId: customer.id,
    }).expect(201);

    const results = await Promise.all(
      [first, second].map((agent) =>
        patch(agent, `/api/tickets/${ticket.id}`, { assigneeId: agent.id }),
      ),
    );
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);

    const { body } = await get(admin, `/api/tickets/${ticket.id}`).expect(200);
    const winner = results.find((r) => r.status === 200)!.body.assignee.id;
    expect(body.assignee.id).toBe(winner);
    // Exactly one assignment event, from the winner
    expect(
      body.events.filter(
        (e: { type: string }) => e.type === 'ASSIGNEE_CHANGED',
      ),
    ).toHaveLength(1);
  });

  it('rejects unknown fields when opening a ticket', async () => {
    const res = await post(admin, '/api/tickets', {
      subject: 'Typo',
      description: 'Misspelt field',
      customerId: customer.id,
      assigneId: admin.id,
    }).expect(400);
    expect(JSON.stringify(res.body)).toContain('assigneId');
  });
});
