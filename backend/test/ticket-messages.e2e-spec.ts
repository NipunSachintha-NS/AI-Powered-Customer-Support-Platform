import { UNKNOWN_ID, useApp, type Session } from './support/harness.js';

interface TicketBody {
  id: string;
  status: string;
  assignee: { id: string } | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  events: {
    type: string;
    fromValue: string | null;
    toValue: string | null;
    actor: { id: string } | null;
  }[];
}

interface MessageBody {
  id: string;
  body: string;
  isInternal: boolean;
  author: { id: string; role: string };
}

describe('Ticket messages (e2e)', () => {
  const { http, registerOrg, makeUser, get, post, patch } = useApp();

  let admin: Session;
  let agent: Session;
  let customer: Session;
  let ticketId: string;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    agent = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
    ticketId = (
      await post(customer, '/api/tickets', {
        subject: 'Printer is broken',
        description: 'It makes noise',
      }).expect(201)
    ).body.id;
  });

  const url = (id = ticketId) => `/api/tickets/${id}/messages`;

  const say = async (
    s: Session,
    body: string,
    isInternal?: boolean,
    expected = 201,
  ): Promise<MessageBody> =>
    (
      await post(s, url(), {
        body,
        ...(isInternal === undefined ? {} : { isInternal }),
      }).expect(expected)
    ).body;

  const ticket = async (): Promise<TicketBody> =>
    (await get(admin, `/api/tickets/${ticketId}`).expect(200)).body;

  const setStatus = (status: string, s = admin) =>
    patch(s, `/api/tickets/${ticketId}`, { status }).expect(200);

  const bodies = async (s: Session, query = '') =>
    (
      (await get(s, `${url()}?${query}`).expect(200)).body.data as MessageBody[]
    ).map((m) => m.body);

  it('answers 401 without a token', async () => {
    await http().get(url()).expect(401);
    await http().post(url()).send({ body: 'hi' }).expect(401);
  });

  describe('posting', () => {
    it('lets the customer and staff reply', async () => {
      const mine = await say(customer, 'Still broken');
      expect(mine).toMatchObject({
        body: 'Still broken',
        isInternal: false,
        author: { id: customer.id, role: 'CUSTOMER' },
      });
      const theirs = await say(agent, 'Looking into it');
      expect(theirs.author).toMatchObject({ id: agent.id, role: 'AGENT' });
      expect(await bodies(customer)).toEqual([
        'Still broken',
        'Looking into it',
      ]);
    });

    it('forbids customers from posting internal notes', async () => {
      await say(customer, 'secret', true, 403);
      expect(await bodies(admin)).toEqual([]);
    });

    it('validates the body with 400', async () => {
      await say(customer, '   ', undefined, 400);
      await say(customer, 'x'.repeat(10_001), undefined, 400);
      await post(customer, url(), {}).expect(400);
      await post(customer, url(), { body: 'ok', isInternal: 'yes' }).expect(
        400,
      );
      await post(customer, '/api/tickets/not-a-uuid/messages', {
        body: 'ok',
      }).expect(400);
    });
  });

  describe('internal notes', () => {
    it('are listed for staff and never for the customer', async () => {
      await say(agent, 'Public reply');
      await say(agent, 'Note to self', true);
      await say(customer, 'Thanks');

      expect(await bodies(agent)).toEqual([
        'Public reply',
        'Note to self',
        'Thanks',
      ]);
      expect(await bodies(customer)).toEqual(['Public reply', 'Thanks']);
    });

    it('do not set firstResponseAt, but the first public staff reply does', async () => {
      await say(agent, 'Note', true);
      expect((await ticket()).firstResponseAt).toBeNull();

      await say(customer, 'Hello?');
      expect((await ticket()).firstResponseAt).toBeNull();

      await say(agent, 'First reply');
      const first = (await ticket()).firstResponseAt;
      expect(first).not.toBeNull();

      await say(agent, 'Second reply');
      await say(admin, 'Third reply');
      expect((await ticket()).firstResponseAt).toBe(first);
    });
  });

  describe('customer replies reopen the ticket', () => {
    it.each(['WAITING_ON_CUSTOMER', 'RESOLVED'])(
      'moves an unassigned %s ticket to OPEN',
      async (status) => {
        await setStatus(status);
        await say(customer, 'Here is more info');

        const t = await ticket();
        expect(t.status).toBe('OPEN');
        expect(t.resolvedAt).toBeNull();
        expect(t.events.at(-1)).toMatchObject({
          type: 'STATUS_CHANGED',
          fromValue: status,
          toValue: 'OPEN',
          actor: { id: customer.id },
        });
      },
    );

    it.each(['WAITING_ON_CUSTOMER', 'RESOLVED'])(
      'moves an assigned %s ticket to IN_PROGRESS',
      async (status) => {
        await patch(admin, `/api/tickets/${ticketId}`, {
          assigneeId: agent.id,
        }).expect(200);
        await setStatus(status);
        await say(customer, 'Here is more info');

        const t = await ticket();
        expect(t.status).toBe('IN_PROGRESS');
        expect(t.events.at(-1)).toMatchObject({
          type: 'STATUS_CHANGED',
          fromValue: status,
          toValue: 'IN_PROGRESS',
          actor: { id: customer.id },
        });
      },
    );

    it.each(['OPEN', 'IN_PROGRESS'])(
      'leaves a %s ticket as it is',
      async (status) => {
        if (status !== 'OPEN') await setStatus(status);
        const before = (await ticket()).events.length;
        await say(customer, 'Ping');
        const t = await ticket();
        expect(t.status).toBe(status);
        expect(t.events).toHaveLength(before);
      },
    );

    it('is not triggered by a staff reply', async () => {
      await setStatus('WAITING_ON_CUSTOMER');
      await say(agent, 'Any update?');
      expect((await ticket()).status).toBe('WAITING_ON_CUSTOMER');
    });
  });

  describe('closed tickets', () => {
    beforeEach(async () => {
      await setStatus('CLOSED');
    });

    it('answers 409 to customer and staff public replies', async () => {
      await say(customer, 'Please help', undefined, 409);
      await say(agent, 'Sorry', undefined, 409);
      await say(agent, 'Sorry', false, 409);
      expect(await bodies(admin)).toEqual([]);
    });

    it('still accepts staff internal notes, without changing the status', async () => {
      await say(agent, 'Post-mortem', true);
      expect(await bodies(agent)).toEqual(['Post-mortem']);
      expect((await ticket()).status).toBe('CLOSED');
    });

    it('does not let customers add internal notes', async () => {
      await say(customer, 'note', true, 403);
    });
  });

  describe('listing', () => {
    it('paginates oldest first with a cursor', async () => {
      for (const b of ['one', 'two', 'three', 'four', 'five']) {
        await say(agent, b);
      }
      const p1 = (await get(customer, `${url()}?limit=2`).expect(200)).body;
      expect(p1.data.map((m: MessageBody) => m.body)).toEqual(['one', 'two']);
      expect(p1.nextCursor).toBe(p1.data[1].id);

      const p2 = (
        await get(customer, `${url()}?limit=2&cursor=${p1.nextCursor}`).expect(
          200,
        )
      ).body;
      expect(p2.data.map((m: MessageBody) => m.body)).toEqual([
        'three',
        'four',
      ]);

      const p3 = (
        await get(customer, `${url()}?limit=2&cursor=${p2.nextCursor}`).expect(
          200,
        )
      ).body;
      expect(p3.data.map((m: MessageBody) => m.body)).toEqual(['five']);
      expect(p3.nextCursor).toBeNull();
    });

    it('answers 400 for bad queries', async () => {
      for (const q of ['limit=0', 'limit=101', 'limit=x', 'cursor=x']) {
        await get(admin, `${url()}?${q}`).expect(400);
      }
    });
  });

  describe('access', () => {
    it('answers 404 for another customer', async () => {
      const other = await makeUser(admin, 'CUSTOMER');
      await get(other, url()).expect(404);
      await say(other, 'Intruder', undefined, 404);
    });

    it('answers 404 for another organization', async () => {
      const otherAdmin = await registerOrg('Globex');
      await get(otherAdmin, url()).expect(404);
      await say(otherAdmin, 'Intruder', undefined, 404);
      await say(otherAdmin, 'Intruder', true, 404);
    });

    it('answers 404 for an unknown ticket', async () => {
      await get(admin, url(UNKNOWN_ID)).expect(404);
      await post(admin, url(UNKNOWN_ID), { body: 'hi' }).expect(404);
    });
  });
});
