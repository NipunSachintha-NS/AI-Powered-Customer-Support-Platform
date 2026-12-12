import { UNKNOWN_ID, useApp, type Session } from './support/harness.js';

interface TicketBody {
  id: string;
  number: number;
  subject: string;
  status: string;
  priority: string;
  assignee: { id: string; firstName: string; lastName: string } | null;
  team: { id: string; name: string } | null;
  customer: { id: string };
  resolvedAt: string | null;
  closedAt: string | null;
  firstResponseAt: string | null;
  events: {
    type: string;
    fromValue: string | null;
    toValue: string | null;
    actor: { id: string } | null;
  }[];
}

describe('Tickets (e2e)', () => {
  const { http, registerOrg, makeUser, get, post, patch } = useApp();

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

  const open = async (
    s: Session,
    body: object = {},
    expected = 201,
  ): Promise<TicketBody> =>
    (
      await post(s, '/api/tickets', {
        subject: 'Printer is broken',
        description: 'It makes noise',
        ...body,
      }).expect(expected)
    ).body;

  const staffOpen = (body: object = {}) =>
    open(admin, { customerId: customer.id, ...body });

  const setTicket = async (
    s: Session,
    id: string,
    body: object,
    expected = 200,
  ): Promise<TicketBody> =>
    (await patch(s, `/api/tickets/${id}`, body).expect(expected)).body;

  const detail = async (s: Session, id: string): Promise<TicketBody> =>
    (await get(s, `/api/tickets/${id}`).expect(200)).body;

  const listNumbers = async (s: Session, query = '') => {
    const res = await get(s, `/api/tickets?${query}`).expect(200);
    return (res.body.data as { number: number }[]).map((t) => t.number);
  };

  const makeTeam = async (s: Session, name = 'Billing') =>
    (await post(s, '/api/teams', { name }).expect(201)).body as { id: string };

  it('answers 401 without a token', async () => {
    await http().get('/api/tickets').expect(401);
    await http().get('/api/tickets/summary').expect(401);
    await http().get(`/api/tickets/${UNKNOWN_ID}`).expect(401);
    await http().post('/api/tickets').send({}).expect(401);
    await http().patch(`/api/tickets/${UNKNOWN_ID}`).send({}).expect(401);
  });

  describe('creating', () => {
    it('lets a customer open a ticket with defaults and a CREATED event', async () => {
      const t = await open(customer);
      expect(t).toMatchObject({
        number: 1,
        subject: 'Printer is broken',
        status: 'OPEN',
        priority: 'MEDIUM',
        assignee: null,
        team: null,
        resolvedAt: null,
        closedAt: null,
        firstResponseAt: null,
      });
      expect(t.customer.id).toBe(customer.id);
      expect(t.events).toHaveLength(1);
      expect(t.events[0]).toMatchObject({
        type: 'CREATED',
        actor: { id: customer.id },
      });
    });

    it('numbers tickets sequentially per organization, independently', async () => {
      const first = await open(customer);
      const second = await open(customer);
      expect([first.number, second.number]).toEqual([1, 2]);

      const otherAdmin = await registerOrg('Globex');
      const otherCustomer = await makeUser(otherAdmin, 'CUSTOMER');
      expect((await open(otherCustomer)).number).toBe(1);
      expect((await open(customer)).number).toBe(3);
    });

    it('gives concurrent creates unique sequential numbers', async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, () => open(customer)),
      );
      expect(results.map((t) => t.number).sort((a, b) => a - b)).toEqual([
        1, 2, 3, 4, 5, 6,
      ]);
    });

    it('forbids customers from setting staff-only fields', async () => {
      const team = await makeTeam(admin);
      for (const extra of [
        { priority: 'HIGH' },
        { assigneeId: agent.id },
        { teamId: team.id },
        { customerId: customer.id },
      ]) {
        await open(customer, extra, 403);
      }
      expect(await listNumbers(admin)).toEqual([]);
    });

    it('lets staff open a ticket for a customer with priority, assignee and team', async () => {
      const team = await makeTeam(admin);
      const t = await staffOpen({
        priority: 'URGENT',
        assigneeId: agent.id,
        teamId: team.id,
      });
      expect(t).toMatchObject({
        priority: 'URGENT',
        assignee: { id: agent.id },
        team: { id: team.id, name: 'Billing' },
      });
      expect(t.customer.id).toBe(customer.id);
      expect(t.events[0]).toMatchObject({
        type: 'CREATED',
        actor: { id: admin.id },
      });
    });

    it('requires staff to give an active customer of the organization', async () => {
      await open(admin, {}, 400); // missing customerId
      await open(admin, { customerId: agent.id }, 400); // not a customer
      await open(admin, { customerId: UNKNOWN_ID }, 400);

      const otherAdmin = await registerOrg('Globex');
      const otherCustomer = await makeUser(otherAdmin, 'CUSTOMER');
      await open(admin, { customerId: otherCustomer.id }, 400);
    });

    it('rejects an inactive customer with 400', async () => {
      await patch(admin, `/api/users/${customer.id}`, {
        isActive: false,
      }).expect(200);
      await open(admin, { customerId: customer.id }, 400);
    });

    it('rejects a bad assignee or team on create with 400', async () => {
      await open(
        admin,
        { customerId: customer.id, assigneeId: customer.id },
        400,
      );
      await open(
        admin,
        { customerId: customer.id, assigneeId: UNKNOWN_ID },
        400,
      );
      await open(admin, { customerId: customer.id, teamId: UNKNOWN_ID }, 400);

      const otherAdmin = await registerOrg('Globex');
      const otherTeam = await makeTeam(otherAdmin);
      await open(admin, { customerId: customer.id, teamId: otherTeam.id }, 400);
      const otherAgent = await makeUser(otherAdmin, 'AGENT');
      await open(
        admin,
        { customerId: customer.id, assigneeId: otherAgent.id },
        400,
      );
    });

    it('applies assignment rules on create for agents', async () => {
      await open(agent, { customerId: customer.id, assigneeId: agent.id });
      await open(
        agent,
        { customerId: customer.id, assigneeId: manager.id },
        403,
      );
    });

    it('validates the body with 400', async () => {
      await open(customer, { subject: 'ab' }, 400);
      await open(customer, { subject: 'x'.repeat(201) }, 400);
      await open(customer, { description: '   ' }, 400);
      await open(customer, { description: 'x'.repeat(10_001) }, 400);
      await open(admin, { customerId: 'nope' }, 400);
      await open(admin, { customerId: customer.id, priority: 'HUGE' }, 400);
      await post(customer, '/api/tickets', {}).expect(400);
    });
  });

  describe('visibility', () => {
    it('shows customers only their own tickets, whatever the filters', async () => {
      const other = await makeUser(admin, 'CUSTOMER');
      await open(customer); // #1
      await open(other); // #2
      await open(customer); // #3

      expect(await listNumbers(customer)).toEqual([3, 1]);
      expect(await listNumbers(other)).toEqual([2]);
      expect(await listNumbers(admin)).toEqual([3, 2, 1]);
      expect(await listNumbers(agent)).toEqual([3, 2, 1]);
      // customerId can't widen a customer's scope
      expect(await listNumbers(customer, `customerId=${other.id}`)).toEqual([]);
      expect(await listNumbers(customer, `customerId=${customer.id}`)).toEqual([
        3, 1,
      ]);
      expect(await listNumbers(customer, 'search=%232')).toEqual([]);
      expect(await listNumbers(admin, `customerId=${other.id}`)).toEqual([2]);
    });

    it('answers 404 for another customer, and for another organization', async () => {
      const other = await makeUser(admin, 'CUSTOMER');
      const t = await open(customer);
      await get(other, `/api/tickets/${t.id}`).expect(404);
      await patch(other, `/api/tickets/${t.id}`, { status: 'CLOSED' }).expect(
        404,
      );

      const otherAdmin = await registerOrg('Globex');
      await get(otherAdmin, `/api/tickets/${t.id}`).expect(404);
      await patch(otherAdmin, `/api/tickets/${t.id}`, {
        priority: 'LOW',
      }).expect(404);
      expect(await listNumbers(otherAdmin)).toEqual([]);
      await get(admin, `/api/tickets/${UNKNOWN_ID}`).expect(404);
    });
  });

  describe('listing', () => {
    it('filters by status (single and comma list) and priority', async () => {
      const a = await staffOpen(); // 1 OPEN
      const b = await staffOpen({ priority: 'HIGH' }); // 2
      const c = await staffOpen(); // 3
      await setTicket(admin, b.id, { status: 'IN_PROGRESS' });
      await setTicket(admin, c.id, { status: 'RESOLVED' });
      expect(a.status).toBe('OPEN');

      expect(await listNumbers(admin, 'status=OPEN')).toEqual([1]);
      expect(await listNumbers(admin, 'status=OPEN,IN_PROGRESS')).toEqual([
        2, 1,
      ]);
      expect(await listNumbers(admin, 'status=OPEN, RESOLVED')).toEqual([3, 1]);
      expect(await listNumbers(admin, 'priority=HIGH')).toEqual([2]);
      expect(await listNumbers(admin, 'priority=HIGH&status=OPEN')).toEqual([]);
    });

    it('filters by assigneeId me, none and a uuid', async () => {
      await staffOpen({ assigneeId: agent.id }); // 1
      await staffOpen({ assigneeId: manager.id }); // 2
      await staffOpen(); // 3

      expect(await listNumbers(agent, 'assigneeId=me')).toEqual([1]);
      expect(await listNumbers(manager, 'assigneeId=me')).toEqual([2]);
      expect(await listNumbers(agent, 'assigneeId=none')).toEqual([3]);
      expect(await listNumbers(agent, `assigneeId=${manager.id}`)).toEqual([2]);
    });

    it('filters by teamId', async () => {
      const team = await makeTeam(admin);
      await staffOpen({ teamId: team.id });
      await staffOpen();
      expect(await listNumbers(admin, `teamId=${team.id}`)).toEqual([1]);
    });

    it('searches by subject (case-insensitive) and by ticket number', async () => {
      await staffOpen({ subject: 'Invoice missing' }); // 1
      await staffOpen({ subject: 'Cannot log in' }); // 2
      await staffOpen({ subject: 'Refund please' }); // 3

      expect(await listNumbers(admin, 'search=INVOICE')).toEqual([1]);
      expect(await listNumbers(admin, 'search=log')).toEqual([2]);
      expect(await listNumbers(admin, 'search=%233')).toEqual([3]);
      expect(await listNumbers(admin, 'search=2')).toEqual([2]);
      expect(await listNumbers(admin, 'search=nothing-matches')).toEqual([]);
    });

    it('paginates newest first with a cursor and no overlap', async () => {
      for (let i = 0; i < 5; i += 1) await open(customer);

      const page1 = (await get(customer, '/api/tickets?limit=2').expect(200))
        .body;
      expect(page1.data.map((t: TicketBody) => t.number)).toEqual([5, 4]);
      expect(page1.nextCursor).toBe(page1.data[1].id);

      const page2 = (
        await get(
          customer,
          `/api/tickets?limit=2&cursor=${page1.nextCursor}`,
        ).expect(200)
      ).body;
      expect(page2.data.map((t: TicketBody) => t.number)).toEqual([3, 2]);

      const page3 = (
        await get(
          customer,
          `/api/tickets?limit=2&cursor=${page2.nextCursor}`,
        ).expect(200)
      ).body;
      expect(page3.data.map((t: TicketBody) => t.number)).toEqual([1]);
      expect(page3.nextCursor).toBeNull();
    });

    it('answers 400 for bad queries', async () => {
      for (const q of [
        'status=NOPE',
        'status=',
        'status=OPEN,NOPE',
        'priority=HUGE',
        'assigneeId=someone',
        'teamId=x',
        'customerId=x',
        'limit=0',
        'limit=101',
        'limit=abc',
        'cursor=x',
        'search=',
      ]) {
        await get(admin, `/api/tickets?${q}`).expect(400);
      }
    });
  });

  describe('assignment', () => {
    it('lets managers assign anyone and unassign', async () => {
      const t = await open(customer);
      const assigned = await setTicket(manager, t.id, { assigneeId: agent.id });
      expect(assigned.assignee?.id).toBe(agent.id);
      const moved = await setTicket(admin, t.id, { assigneeId: manager.id });
      expect(moved.assignee?.id).toBe(manager.id);
      const cleared = await setTicket(admin, t.id, { assigneeId: null });
      expect(cleared.assignee).toBeNull();
    });

    it('lets agents take unassigned tickets and unassign themselves only', async () => {
      const other = await makeUser(admin, 'AGENT');
      const t = await open(customer);

      await setTicket(agent, t.id, { assigneeId: manager.id }, 403);
      await setTicket(agent, t.id, { assigneeId: null }, 200); // no-op
      expect(
        (await setTicket(agent, t.id, { assigneeId: agent.id })).assignee?.id,
      ).toBe(agent.id);

      // colleague's ticket cannot be taken (409: they got there first) or reassigned
      await setTicket(other, t.id, { assigneeId: other.id }, 409);
      await setTicket(other, t.id, { assigneeId: null }, 403);
      await setTicket(agent, t.id, { assigneeId: other.id }, 403);

      expect(
        (await setTicket(agent, t.id, { assigneeId: null })).assignee,
      ).toBeNull();
    });

    it('requires the assignee to be an active staff member of the organization', async () => {
      const t = await open(customer);
      await setTicket(admin, t.id, { assigneeId: customer.id }, 400);
      await setTicket(admin, t.id, { assigneeId: UNKNOWN_ID }, 400);

      const otherAdmin = await registerOrg('Globex');
      const otherAgent = await makeUser(otherAdmin, 'AGENT');
      await setTicket(admin, t.id, { assigneeId: otherAgent.id }, 400);

      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );
      await setTicket(admin, t.id, { assigneeId: agent.id }, 400);
    });

    it('requires the team to belong to the organization', async () => {
      const t = await open(customer);
      await setTicket(admin, t.id, { teamId: UNKNOWN_ID }, 400);
      const otherAdmin = await registerOrg('Globex');
      const otherTeam = await makeTeam(otherAdmin);
      await setTicket(admin, t.id, { teamId: otherTeam.id }, 400);

      const team = await makeTeam(admin);
      expect((await setTicket(agent, t.id, { teamId: team.id })).team?.id).toBe(
        team.id,
      );
      expect((await setTicket(agent, t.id, { teamId: null })).team).toBeNull();
    });
  });

  describe('status', () => {
    const walk = async (t: TicketBody, steps: string[]) => {
      for (const s of steps) await setTicket(admin, t.id, { status: s });
    };

    it('allows valid transitions', async () => {
      const t = await open(customer);
      await walk(t, [
        'IN_PROGRESS',
        'WAITING_ON_CUSTOMER',
        'RESOLVED',
        'IN_PROGRESS',
        'RESOLVED',
        'OPEN',
        'CLOSED',
        'OPEN',
      ]);
      expect((await detail(admin, t.id)).status).toBe('OPEN');
    });

    it('answers 409 for invalid transitions', async () => {
      const t = await open(customer);
      await walk(t, ['RESOLVED']);
      await setTicket(admin, t.id, { status: 'WAITING_ON_CUSTOMER' }, 409);
      await walk(t, ['CLOSED']);
      for (const s of ['IN_PROGRESS', 'WAITING_ON_CUSTOMER', 'RESOLVED']) {
        await setTicket(admin, t.id, { status: s }, 409);
      }
      expect((await detail(admin, t.id)).status).toBe('CLOSED');
    });

    it('sets and clears the lifecycle timestamps', async () => {
      const t = await open(customer);
      const resolved = await setTicket(admin, t.id, { status: 'RESOLVED' });
      expect(resolved.resolvedAt).not.toBeNull();
      expect(resolved.closedAt).toBeNull();

      const closed = await setTicket(admin, t.id, { status: 'CLOSED' });
      expect(closed.resolvedAt).toBe(resolved.resolvedAt);
      expect(closed.closedAt).not.toBeNull();

      const reopened = await setTicket(admin, t.id, { status: 'OPEN' });
      expect(reopened.resolvedAt).toBeNull();
      expect(reopened.closedAt).toBeNull();

      // closing without resolving stamps only closedAt
      const direct = await setTicket(admin, t.id, { status: 'CLOSED' });
      expect(direct.resolvedAt).toBeNull();
      expect(direct.closedAt).not.toBeNull();
    });

    it('lets customers only close their own ticket', async () => {
      const t = await open(customer);
      await setTicket(customer, t.id, { priority: 'URGENT' }, 403);
      await setTicket(customer, t.id, { subject: 'Changed it' }, 403);
      await setTicket(customer, t.id, { status: 'RESOLVED' }, 403);
      await setTicket(
        customer,
        t.id,
        { status: 'CLOSED', priority: 'LOW' },
        403,
      );
      await setTicket(customer, t.id, { assigneeId: null }, 403);

      const closed = await setTicket(customer, t.id, { status: 'CLOSED' });
      expect(closed.status).toBe('CLOSED');
      expect(closed.closedAt).not.toBeNull();
      expect(closed.events.at(-1)).toMatchObject({
        type: 'STATUS_CHANGED',
        fromValue: 'OPEN',
        toValue: 'CLOSED',
        actor: { id: customer.id },
      });

      await setTicket(customer, t.id, { status: 'OPEN' }, 403); // only staff reopen
      expect((await setTicket(agent, t.id, { status: 'OPEN' })).status).toBe(
        'OPEN',
      );
    });

    it('changes the subject without an event', async () => {
      const t = await open(customer);
      const res = await setTicket(agent, t.id, { subject: 'New subject' });
      expect(res.subject).toBe('New subject');
      expect(res.events).toHaveLength(1);
    });
  });

  describe('events', () => {
    it('records type, from, to and actor for each change', async () => {
      const team = await makeTeam(admin, 'Billing');
      const t = await open(customer);

      await setTicket(agent, t.id, { status: 'IN_PROGRESS' });
      await setTicket(manager, t.id, { priority: 'HIGH' });
      const withAssignee = await setTicket(manager, t.id, {
        assigneeId: agent.id,
      });
      const name = `${withAssignee.assignee!.firstName} ${withAssignee.assignee!.lastName}`;
      await setTicket(admin, t.id, { teamId: team.id });
      await setTicket(admin, t.id, { teamId: null });
      const final = await setTicket(admin, t.id, { assigneeId: null });

      expect(
        final.events.map((e) => [e.type, e.fromValue, e.toValue, e.actor?.id]),
      ).toEqual([
        ['CREATED', null, null, customer.id],
        ['STATUS_CHANGED', 'OPEN', 'IN_PROGRESS', agent.id],
        ['PRIORITY_CHANGED', 'MEDIUM', 'HIGH', manager.id],
        ['ASSIGNEE_CHANGED', null, name, manager.id],
        ['TEAM_CHANGED', null, 'Billing', admin.id],
        ['TEAM_CHANGED', 'Billing', null, admin.id],
        ['ASSIGNEE_CHANGED', name, null, admin.id],
      ]);
    });

    it('records several events for one multi-field patch', async () => {
      const t = await open(customer);
      const res = await setTicket(admin, t.id, {
        status: 'RESOLVED',
        priority: 'LOW',
        assigneeId: agent.id,
      });
      expect(res.events.map((e) => e.type).sort()).toEqual(
        [
          'ASSIGNEE_CHANGED',
          'CREATED',
          'PRIORITY_CHANGED',
          'STATUS_CHANGED',
        ].sort(),
      );
    });

    it('records no event for a no-op change', async () => {
      const t = await open(customer);
      const res = await setTicket(admin, t.id, {
        status: 'OPEN',
        priority: 'MEDIUM',
        assigneeId: null,
        teamId: null,
      });
      expect(res.events).toHaveLength(1);
    });

    it('records nothing when a patch fails midway', async () => {
      const t = await open(customer);
      await setTicket(
        admin,
        t.id,
        { priority: 'HIGH', assigneeId: customer.id },
        400,
      );
      const after = await detail(admin, t.id);
      expect(after.priority).toBe('MEDIUM');
      expect(after.events).toHaveLength(1);
    });
  });

  describe('summary', () => {
    it('counts tickets by status, assigned to me and unassigned', async () => {
      await staffOpen({ assigneeId: agent.id }); // OPEN mine
      const b = await staffOpen({ assigneeId: agent.id }); // -> RESOLVED
      const c = await staffOpen(); // -> CLOSED, unassigned
      await staffOpen({ assigneeId: manager.id }); // IN_PROGRESS later
      await staffOpen(); // OPEN unassigned
      await setTicket(admin, b.id, { status: 'RESOLVED' });
      await setTicket(admin, c.id, { status: 'CLOSED' });

      const res = (await get(agent, '/api/tickets/summary').expect(200)).body;
      expect(res).toEqual({
        byStatus: {
          OPEN: 3,
          IN_PROGRESS: 0,
          WAITING_ON_CUSTOMER: 0,
          RESOLVED: 1,
          CLOSED: 1,
        },
        assignedToMe: 1,
        unassigned: 1,
      });
    });

    it('scopes the summary for customers and organizations', async () => {
      const other = await makeUser(admin, 'CUSTOMER');
      await open(customer);
      await open(other);
      await open(other);

      const mine = (await get(customer, '/api/tickets/summary').expect(200))
        .body;
      expect(mine.byStatus.OPEN).toBe(1);
      expect(mine.unassigned).toBe(1);

      const otherAdmin = await registerOrg('Globex');
      const empty = (await get(otherAdmin, '/api/tickets/summary').expect(200))
        .body;
      expect(empty).toEqual({
        byStatus: {
          OPEN: 0,
          IN_PROGRESS: 0,
          WAITING_ON_CUSTOMER: 0,
          RESOLVED: 0,
          CLOSED: 0,
        },
        assignedToMe: 0,
        unassigned: 0,
      });
    });
  });

  describe('validation', () => {
    it('answers 400 for bad ids and patch bodies', async () => {
      const t = await open(customer);
      await get(admin, '/api/tickets/not-a-uuid').expect(400);
      await patch(admin, '/api/tickets/not-a-uuid', { priority: 'LOW' }).expect(
        400,
      );
      for (const body of [
        {},
        { status: 'DONE' },
        { priority: 'HUGE' },
        { assigneeId: 'x' },
        { teamId: 'x' },
        { subject: 'ab' },
        { customerId: customer.id },
        { number: 5 },
      ]) {
        await patch(admin, `/api/tickets/${t.id}`, body).expect(400);
      }
    });
  });
});
