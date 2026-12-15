import { useApp, type Session } from './support/harness.js';

/** Staff who lose access hand their unfinished tickets back to the queue. */
describe('Releasing tickets when staff lose access (e2e)', () => {
  const { registerOrg, makeUser, get, post, patch } = useApp();

  let admin: Session;
  let agent: Session;
  let customer: Session;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    agent = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
  });

  /** Opens a ticket assigned to the agent and moves it to `status`. */
  const assignedTicket = async (status?: string): Promise<string> => {
    const { body } = await post(admin, '/api/tickets', {
      subject: 'Broken invoice',
      description: 'Totals are wrong',
      customerId: customer.id,
      assigneeId: agent.id,
    }).expect(201);
    if (status) {
      await patch(admin, `/api/tickets/${body.id}`, { status }).expect(200);
    }
    return body.id as string;
  };

  it.each([
    ['deactivated', { isActive: false }],
    ['demoted to customer', { role: 'CUSTOMER' }],
  ])(
    'unassigns open and resolved tickets when the agent is %s',
    async (_, change) => {
      const open = await assignedTicket();
      const resolved = await assignedTicket('RESOLVED');
      const closed = await assignedTicket('CLOSED');

      await patch(admin, `/api/users/${agent.id}`, change).expect(200);

      for (const id of [open, resolved]) {
        const { body } = await get(admin, `/api/tickets/${id}`).expect(200);
        expect(body.assignee).toBeNull();
        expect(body.events.at(-1)).toMatchObject({
          type: 'ASSIGNEE_CHANGED',
          fromValue: expect.stringMatching(/^Agent N\d+$/),
          toValue: null,
          actor: { id: admin.id },
        });
      }
      // Closed tickets keep their assignee as history
      const { body } = await get(admin, `/api/tickets/${closed}`).expect(200);
      expect(body.assignee).toMatchObject({ id: agent.id });

      const summary = await get(admin, '/api/tickets/summary').expect(200);
      expect(summary.body.unassigned).toBe(1); // the open one; resolved isn't "active"
    },
  );

  it('lets another agent pick up a released ticket', async () => {
    const id = await assignedTicket();
    const colleague = await makeUser(admin, 'AGENT');
    await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
      200,
    );

    const { body } = await patch(colleague, `/api/tickets/${id}`, {
      assigneeId: colleague.id,
    }).expect(200);
    expect(body.assignee).toMatchObject({ id: colleague.id });
  });

  it('leaves tickets alone for changes that keep the user on staff', async () => {
    const id = await assignedTicket();
    await patch(admin, `/api/users/${agent.id}`, { role: 'MANAGER' }).expect(
      200,
    );

    const { body } = await get(admin, `/api/tickets/${id}`).expect(200);
    expect(body.assignee).toMatchObject({ id: agent.id });
  });
});
