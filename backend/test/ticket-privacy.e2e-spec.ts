import { useApp, type Session } from './support/harness.js';

/** What a customer can learn about internal work on their ticket. */
describe('Ticket privacy for customers (e2e)', () => {
  const { registerOrg, makeUser, get, post, patch } = useApp();

  let admin: Session;
  let agent: Session;
  let customer: Session;
  let ticketId: string;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    agent = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
    const { body: team } = await post(admin, '/api/teams', {
      name: 'VIP & Enterprise',
    }).expect(201);
    const { body } = await post(customer, '/api/tickets', {
      subject: 'Cannot log in',
      description: 'Since this morning',
    }).expect(201);
    ticketId = body.id as string;
    await patch(admin, `/api/tickets/${ticketId}`, {
      teamId: team.id,
      priority: 'HIGH',
      assigneeId: agent.id,
      status: 'IN_PROGRESS',
    }).expect(200);
  });

  it('hides the team and triage history from the customer', async () => {
    const { body } = await get(customer, `/api/tickets/${ticketId}`).expect(
      200,
    );
    expect(body.team).toBeNull();
    expect(body.priority).toBe('HIGH');
    expect(body.assignee).toMatchObject({ id: agent.id });
    expect(body.events.map((e: { type: string }) => e.type).sort()).toEqual([
      'ASSIGNEE_CHANGED',
      'CREATED',
      'STATUS_CHANGED',
    ]);

    const list = await get(customer, '/api/tickets').expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].team).toBeNull();

    // Closing returns the ticket too, with the same view
    const closed = await patch(customer, `/api/tickets/${ticketId}`, {
      status: 'CLOSED',
    }).expect(200);
    expect(closed.body.team).toBeNull();
    expect(
      closed.body.events.some(
        (e: { type: string }) => e.type === 'TEAM_CHANGED',
      ),
    ).toBe(false);
  });

  it('still shows staff the full picture', async () => {
    const { body } = await get(agent, `/api/tickets/${ticketId}`).expect(200);
    expect(body.team).toMatchObject({ name: 'VIP & Enterprise' });
    expect(body.events.map((e: { type: string }) => e.type)).toEqual(
      expect.arrayContaining(['PRIORITY_CHANGED', 'TEAM_CHANGED']),
    );
  });

  it('does not bump updatedAt for internal notes, only for replies', async () => {
    const updatedAt = async () =>
      (await get(customer, `/api/tickets/${ticketId}`).expect(200)).body
        .updatedAt as string;

    const before = await updatedAt();
    await post(agent, `/api/tickets/${ticketId}/messages`, {
      body: 'Customer is on the legacy plan',
      isInternal: true,
    }).expect(201);
    expect(await updatedAt()).toBe(before);

    await post(agent, `/api/tickets/${ticketId}/messages`, {
      body: 'We are looking into it',
    }).expect(201);
    expect(new Date(await updatedAt()).getTime()).toBeGreaterThan(
      new Date(before).getTime(),
    );
  });
});
