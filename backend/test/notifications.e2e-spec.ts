import { FakeModel, type FakeAnswer } from '@nestjs/ai/testing';
import { eventually } from './support/eventually.js';
import { UNKNOWN_ID, useApp, type Session } from './support/harness.js';

interface Notification {
  id: string;
  userId: string;
  type: string;
  ticketId: string;
  readAt: string | null;
  data: {
    ticketNumber: number;
    subject: string;
    actorName: string | null;
    excerpt?: string;
    status?: string;
    teamName?: string;
  };
}

describe('Notifications (e2e)', () => {
  const { http, prisma, registerOrg, makeUser, get, post, patch } = useApp();

  let admin: Session;
  let agent: Session;
  let colleague: Session;
  let customer: Session;
  let teamId: string;
  let ticketId: string;

  const open = async (by: Session, fields: object = {}): Promise<string> =>
    (
      await post(by, '/api/tickets', {
        subject: 'Printer is broken',
        description: 'It makes noise',
        ...fields,
      }).expect(201)
    ).body.id;

  const inbox = async (s: Session, query = ''): Promise<Notification[]> =>
    (await get(s, `/api/notifications${query}`).expect(200)).body.data;

  const types = async (s: Session) => (await inbox(s)).map((n) => n.type);

  const unread = async (s: Session): Promise<number> =>
    (await get(s, '/api/notifications/unread-count').expect(200)).body.count;

  const update = (s: Session, fields: object, id = ticketId) =>
    patch(s, `/api/tickets/${id}`, fields).expect(200);

  const say = (s: Session, body: string, isInternal = false, id = ticketId) =>
    post(s, `/api/tickets/${id}/messages`, { body, isInternal }).expect(201);

  const addMember = (team: string, user: Session) =>
    http()
      .put(`/api/teams/${team}/members/${user.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(204);

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    agent = await makeUser(admin, 'AGENT');
    colleague = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
    teamId = (await post(admin, '/api/teams', { name: 'Billing' }).expect(201))
      .body.id;
    ticketId = await open(customer);
  });

  it('answers 401 without a token', async () => {
    await http().get('/api/notifications').expect(401);
    await http().get('/api/notifications/unread-count').expect(401);
    await http().post('/api/notifications/read').send({}).expect(401);
  });

  describe('assignment and routing', () => {
    it('tells the new assignee, with who did it', async () => {
      await update(admin, { assigneeId: agent.id });

      const [n] = await inbox(agent);
      expect(n).toMatchObject({
        type: 'TICKET_ASSIGNED',
        ticketId,
        userId: agent.id,
        readAt: null,
        data: { subject: 'Printer is broken', actorName: 'Admin Acme' },
      });
      expect(await types(admin)).toEqual([]);
      expect(await types(customer)).toEqual([]);
    });

    it('does not tell someone who assigned the ticket to themselves', async () => {
      await update(agent, { assigneeId: agent.id });
      // Same when staff open a ticket already assigned to themselves
      await open(agent, { customerId: customer.id, assigneeId: agent.id });

      expect(await types(agent)).toEqual([]);
    });

    it('tells the assignee of a ticket opened by staff with an assignee', async () => {
      await open(admin, { customerId: customer.id, assigneeId: agent.id });
      expect(await types(agent)).toEqual(['TICKET_ASSIGNED']);
    });

    it('tells the active members of a team a ticket is routed to, not the actor', async () => {
      const inactive = await makeUser(admin, 'AGENT');
      for (const member of [agent, colleague, inactive, admin]) {
        await addMember(teamId, member);
      }
      await prisma().user.update({
        where: { id: inactive.id },
        data: { isActive: false },
      });

      await update(admin, { teamId });

      for (const member of [agent, colleague]) {
        const [n] = await inbox(member);
        expect(n).toMatchObject({
          type: 'TICKET_ROUTED',
          data: { teamName: 'Billing', actorName: 'Admin Acme' },
        });
      }
      expect(await types(admin)).toEqual([]);
      expect(
        await prisma().notification.count({ where: { userId: inactive.id } }),
      ).toBe(0);
    });

    it('tells the team when staff open a ticket for it', async () => {
      await addMember(teamId, agent);
      await open(admin, { customerId: customer.id, teamId });
      expect(await types(agent)).toEqual(['TICKET_ROUTED']);
    });

    it('does not tell the team when the ticket is already assigned', async () => {
      await addMember(teamId, colleague);
      await update(admin, { assigneeId: agent.id });
      await update(admin, { teamId });

      expect(await types(colleague)).toEqual([]);
      expect(await types(agent)).toEqual(['TICKET_ASSIGNED']);
    });
  });

  describe('messages', () => {
    it('sends a customer reply to the assignee', async () => {
      await update(admin, { assigneeId: agent.id });
      await say(customer, 'Still broken');

      const replies = (await inbox(agent)).filter(
        (n) => n.type === 'TICKET_REPLY',
      );
      expect(replies).toHaveLength(1);
      expect(replies[0]!.data).toMatchObject({
        excerpt: 'Still broken',
        actorName: expect.stringContaining('Customer'),
      });
      expect(await types(colleague)).toEqual([]);
      expect(await types(customer)).toEqual([]);
    });

    it('sends a customer reply on an unassigned, routed ticket to the team', async () => {
      await addMember(teamId, agent);
      await addMember(teamId, colleague);
      await update(admin, { teamId });
      await say(customer, 'Hello?');

      for (const member of [agent, colleague]) {
        expect(await types(member)).toEqual(['TICKET_REPLY', 'TICKET_ROUTED']);
      }
    });

    it('tells nobody of a customer reply on an unassigned, unrouted ticket', async () => {
      await say(customer, 'Hello?');
      expect(await prisma().notification.count()).toBe(0);
    });

    it('sends a staff reply to the customer and to the assignee', async () => {
      await update(admin, { assigneeId: agent.id });
      await say(colleague, 'We are on it');

      expect(await types(customer)).toEqual(['TICKET_REPLY']);
      expect((await inbox(agent))[0]).toMatchObject({ type: 'TICKET_REPLY' });
      // Not the assignee's own reply
      await say(agent, 'Update');
      expect(await types(agent)).toEqual(['TICKET_REPLY', 'TICKET_ASSIGNED']);
      expect(await types(customer)).toEqual(['TICKET_REPLY', 'TICKET_REPLY']);
      expect(await types(colleague)).toEqual([]);
    });

    it('sends an internal note to the assignee only, never the customer', async () => {
      await update(admin, { assigneeId: agent.id });
      await say(colleague, 'Customer is difficult', true);
      await say(agent, 'My own note', true);

      expect((await inbox(agent))[0]).toMatchObject({
        type: 'TICKET_NOTE',
        data: { excerpt: 'Customer is difficult' },
      });
      expect(await types(agent)).toEqual(['TICKET_NOTE', 'TICKET_ASSIGNED']);
      expect(await types(customer)).toEqual([]);
      expect(await types(admin)).toEqual([]);
    });

    it('collapses whitespace and truncates the excerpt to 140 characters', async () => {
      await update(admin, { assigneeId: agent.id });
      await say(colleague, `Line one\n\n   line   two\t${'x'.repeat(300)}`);

      const excerpt = (await inbox(customer))[0]!.data.excerpt!;
      expect(excerpt).toHaveLength(140);
      expect(excerpt.endsWith('…')).toBe(true);
      expect(excerpt.startsWith('Line one line two xxx')).toBe(true);
    });
  });

  describe('status changes', () => {
    it('tells the customer when staff resolve or close the ticket', async () => {
      await update(agent, { status: 'IN_PROGRESS' });
      expect(await types(customer)).toEqual([]);

      await update(agent, { status: 'RESOLVED' });
      await update(agent, { status: 'CLOSED' });

      const list = await inbox(customer);
      expect(list.map((n) => [n.type, n.data.status])).toEqual([
        ['TICKET_STATUS_CHANGED', 'CLOSED'],
        ['TICKET_STATUS_CHANGED', 'RESOLVED'],
      ]);
      expect(await types(agent)).toEqual([]);
    });

    it('tells the assignee when the customer closes their ticket', async () => {
      await update(admin, { assigneeId: agent.id });
      await update(customer, { status: 'CLOSED' });

      expect((await inbox(agent))[0]).toMatchObject({
        type: 'TICKET_STATUS_CHANGED',
        data: { status: 'CLOSED' },
      });
      expect(await types(customer)).toEqual([]);
    });
  });

  describe('reading', () => {
    /** Three notifications for the agent, on two tickets. */
    let other: string;
    beforeEach(async () => {
      other = await open(customer, { subject: 'Second ticket' });
      await update(admin, { assigneeId: agent.id });
      await update(admin, { assigneeId: agent.id }, other);
      await say(customer, 'One');
    });

    it('lists newest first, with unread filter, pages and a cursor', async () => {
      const all = await inbox(agent);
      expect(all.map((n) => n.type)).toEqual([
        'TICKET_REPLY',
        'TICKET_ASSIGNED',
        'TICKET_ASSIGNED',
      ]);

      const first = await get(agent, '/api/notifications?limit=2').expect(200);
      expect(first.body.data.map((n: Notification) => n.id)).toEqual(
        all.slice(0, 2).map((n) => n.id),
      );
      expect(first.body.nextCursor).toBe(all[1]!.id);
      const second = await get(
        agent,
        `/api/notifications?limit=2&cursor=${first.body.nextCursor}`,
      ).expect(200);
      expect(second.body.data.map((n: Notification) => n.id)).toEqual([
        all[2]!.id,
      ]);
      expect(second.body.nextCursor).toBeNull();

      await post(agent, '/api/notifications/read', { ids: [all[0]!.id] });
      expect(await inbox(agent, '?unread=true')).toHaveLength(2);
      const read = await inbox(agent, '?unread=false');
      expect(read.map((n) => n.id)).toEqual([all[0]!.id]);
      expect(read[0]!.readAt).not.toBeNull();
    });

    it('counts unread ones', async () => {
      expect(await unread(agent)).toBe(3);
      expect(await unread(customer)).toBe(0);
    });

    it('marks notifications read by id', async () => {
      const all = await inbox(agent);
      const res = await post(agent, '/api/notifications/read', {
        ids: [all[0]!.id, all[1]!.id],
      }).expect(200);
      expect(res.body).toEqual({ count: 2 });
      expect(await unread(agent)).toBe(1);

      // Idempotent
      const again = await post(agent, '/api/notifications/read', {
        ids: [all[0]!.id],
      }).expect(200);
      expect(again.body).toEqual({ count: 0 });
    });

    it('marks the notifications of one ticket read', async () => {
      const res = await post(agent, '/api/notifications/read', {
        ticketId,
      }).expect(200);
      expect(res.body).toEqual({ count: 2 });
      const left = await inbox(agent, '?unread=true');
      expect(left.map((n) => n.ticketId)).toEqual([other]);
    });

    it('marks everything read with an empty body', async () => {
      const res = await post(agent, '/api/notifications/read', {}).expect(200);
      expect(res.body).toEqual({ count: 3 });
      expect(await unread(agent)).toBe(0);
    });

    it("does not touch someone else's notifications", async () => {
      const [mine] = await inbox(agent);
      const res = await post(colleague, '/api/notifications/read', {
        ids: [mine!.id],
      }).expect(200);
      expect(res.body).toEqual({ count: 0 });
      expect(await unread(agent)).toBe(3);

      // An empty body only reads the caller's own
      await post(colleague, '/api/notifications/read', {}).expect(200);
      expect(await unread(agent)).toBe(3);
    });

    it('rejects bad input', async () => {
      await post(agent, '/api/notifications/read', {
        ids: ['not-a-uuid'],
      }).expect(400);
      await post(agent, '/api/notifications/read', { ticketId: '1' }).expect(
        400,
      );
      await post(agent, '/api/notifications/read', {
        ids: [UNKNOWN_ID],
        all: true,
      }).expect(400);
      await post(agent, '/api/notifications/read', { ids: [] }).expect(400);
      await get(agent, '/api/notifications?limit=0').expect(400);
      await get(agent, '/api/notifications?limit=51').expect(400);
      await get(agent, '/api/notifications?cursor=nope').expect(400);
      await get(agent, '/api/notifications?unread=maybe').expect(400);
    });
  });

  it('deletes the notifications of a user demoted to customer', async () => {
    await update(admin, { assigneeId: agent.id });
    expect(await unread(agent)).toBe(1);

    await patch(admin, `/api/users/${agent.id}`, { role: 'CUSTOMER' }).expect(
      200,
    );

    expect(
      await prisma().notification.count({ where: { userId: agent.id } }),
    ).toBe(0);
    expect(await unread(agent)).toBe(0);
  });

  // A closed ticket keeps its assignee as history, even one who has since
  // lost access, and staff can reopen it and keep working on it.
  it.each([
    ['demoted to customer', { role: 'CUSTOMER' }],
    ['deactivated', { isActive: false }],
  ])(
    'tells an assignee who was %s nothing more about the ticket',
    async (_, change) => {
      await update(admin, { assigneeId: agent.id });
      await update(admin, { status: 'CLOSED' });
      await patch(admin, `/api/users/${agent.id}`, change).expect(200);
      const before = await prisma().notification.count({
        where: { userId: agent.id },
      });

      await say(admin, 'INTERNAL: refund approved', true);
      await update(admin, { status: 'OPEN' });
      await say(customer, 'It is still broken');
      await update(customer, { status: 'CLOSED' });

      expect(
        await prisma().notification.count({ where: { userId: agent.id } }),
      ).toBe(before);
      // The customer still hears about staff work on their ticket
      expect(await types(customer)).toContain('TICKET_STATUS_CHANGED');
    },
  );
});

describe('Notifications of AI triage (e2e)', () => {
  const triageAnswer = (team: number | null): FakeAnswer => ({
    object: {
      category: 'BILLING',
      priority: 'HIGH',
      team,
      summary: 'Charged twice.',
      reason: 'Money taken wrongly.',
    },
  });
  const model = new FakeModel(() => triageAnswer(1));
  const { registerOrg, makeUser, get, post, http } = useApp({
    chat: model,
    triage: true,
  });

  it('tells the routed team, with no actor name', async () => {
    const admin = await registerOrg('Acme');
    const agent = await makeUser(admin, 'AGENT');
    const customer = await makeUser(admin, 'CUSTOMER');
    const { body: team } = await post(admin, '/api/teams', {
      name: 'Billing',
      description: 'Payments',
    }).expect(201);
    await http()
      .put(`/api/teams/${team.id}/members/${agent.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(204);

    const { body: ticket } = await post(customer, '/api/tickets', {
      subject: 'Charged twice',
      description: 'I was charged twice for order 1234.',
    }).expect(201);

    await eventually(async () => {
      const { body } = await get(agent, '/api/notifications').expect(200);
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({
        type: 'TICKET_ROUTED',
        ticketId: ticket.id,
        data: { actorName: null, teamName: 'Billing' },
      });
    });
  });
});
