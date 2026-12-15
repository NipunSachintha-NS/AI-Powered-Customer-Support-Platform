import { JwtService } from '@nestjs/jwt';
import { io, type Socket } from 'socket.io-client';
import { useApp, type Session } from './support/harness.js';

const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));

describe('Realtime events (e2e)', () => {
  const { baseUrl, prisma, registerOrg, makeUser, get, post, patch, del } =
    useApp({ listen: true });

  let admin: Session;
  let agent: Session;
  let customer: Session;
  let ticketId: string;
  const sockets: Socket[] = [];

  /** An event received by a socket, recorded from the moment it connected. */
  interface Live {
    socket: Socket;
    events: { name: string; payload: unknown }[];
  }

  const EVENTS = [
    'notification',
    'ticket.changed',
    'tickets.changed',
    'notifications.read',
  ];

  const open = (token: string): Socket => {
    const socket = io(baseUrl(), {
      path: '/api/socket.io',
      transports: ['websocket'],
      auth: { token },
      forceNew: true,
      reconnection: false,
    });
    sockets.push(socket);
    return socket;
  };

  /** Connects, and waits until the server has put the socket in its rooms. */
  const connect = async (token: string): Promise<Live> => {
    const socket = open(token);
    const live: Live = { socket, events: [] };
    for (const name of EVENTS) {
      socket.on(name, (payload?: unknown) =>
        live.events.push({ name, payload }),
      );
    }
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    await settle(100);
    return live;
  };

  const refused = (token?: string): Promise<string> => {
    const socket = open(token as string);
    return new Promise((resolve, reject) => {
      socket.once('connect', () => reject(new Error('connected')));
      socket.once('connect_error', (error) => resolve(error.message));
    });
  };

  /** Resolves with the payload of the next event of that name, or fails. */
  const next = (live: Live, name: string, timeoutMs = 5000) =>
    new Promise<unknown>((resolve, reject) => {
      const found = live.events.find((e) => e.name === name);
      if (found) return resolve(found.payload);
      const timer = setTimeout(
        () => reject(new Error(`No "${name}" within ${timeoutMs}ms`)),
        timeoutMs,
      );
      live.socket.once(name, (payload?: unknown) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });

  const count = (live: Live, name: string) =>
    live.events.filter((e) => e.name === name).length;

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

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.close();
  });

  const say = (s: Session, body: string, isInternal = false) =>
    post(s, `/api/tickets/${ticketId}/messages`, { body, isInternal }).expect(
      201,
    );

  describe('connecting', () => {
    it('refuses a client without a token', async () => {
      expect(await refused(undefined)).toBe('unauthorized');
    });

    it('refuses a garbage token', async () => {
      expect(await refused('not.a.token')).toBe('unauthorized');
    });

    it('refuses a deactivated user', async () => {
      await prisma().user.update({
        where: { id: customer.id },
        data: { isActive: false },
      });
      expect(await refused(customer.token)).toBe('unauthorized');
    });

    it('refuses a token that has expired', async () => {
      const expired = await signToken(customer.id, -10);
      expect(await refused(expired)).toBe('unauthorized');
    });

    it('answers unavailable, not unauthorized, when the check itself fails', async () => {
      // "unauthorized" sends the client to refresh its session: an outage
      // must not, or every tab would rotate refresh tokens in a loop
      const lookup = vi
        .spyOn(prisma().user, 'findUnique')
        .mockRejectedValueOnce(new Error('Timed out fetching a connection'));
      try {
        expect(await refused(customer.token)).toBe('unavailable');
      } finally {
        lookup.mockRestore();
      }
    });
  });

  describe('events', () => {
    it('pushes a staff reply to the customer, as GET /api/notifications has it', async () => {
      const live = await connect(customer.token);
      await say(agent, 'We are on it');

      const pushed = (await next(live, 'notification')) as { id: string };
      const { body } = await get(customer, '/api/notifications').expect(200);
      expect(body.data).toHaveLength(1);
      expect(pushed).toEqual(body.data[0]);
      expect(pushed).toMatchObject({
        type: 'TICKET_REPLY',
        userId: customer.id,
        data: { excerpt: 'We are on it' },
      });
    });

    it('tells staff of an internal note, but not the customer', async () => {
      const staff = await connect(agent.token);
      const mine = await connect(customer.token);

      await say(admin, 'Customer seems upset', true);

      expect(await next(staff, 'ticket.changed')).toEqual({ ticketId });
      await settle();
      expect(count(mine, 'ticket.changed')).toBe(0);
      expect(count(mine, 'notification')).toBe(0);

      // A public reply reaches both
      await say(admin, 'Hello');
      expect(await next(mine, 'ticket.changed')).toEqual({ ticketId });
    });

    it('does not tell the customer of a team change', async () => {
      const { body: team } = await post(admin, '/api/teams', {
        name: 'Billing',
      }).expect(201);
      const staff = await connect(agent.token);
      const mine = await connect(customer.token);

      await patch(admin, `/api/tickets/${ticketId}`, {
        teamId: team.id,
      }).expect(200);

      expect(await next(staff, 'ticket.changed')).toEqual({ ticketId });
      await settle();
      expect(count(mine, 'ticket.changed')).toBe(0);
    });

    it('never sends events of one organization to another', async () => {
      const other = await registerOrg('Other');
      const outsider = await makeUser(other, 'CUSTOMER');
      const outsiderStaff = await connect(other.token);
      const outsiderCustomer = await connect(outsider.token);
      const staff = await connect(agent.token);

      await say(agent, 'We are on it');

      await next(staff, 'ticket.changed');
      await settle();
      for (const live of [outsiderStaff, outsiderCustomer]) {
        expect(live.events).toEqual([]);
      }
    });

    it('tells the other sockets of a user when they read notifications', async () => {
      await say(agent, 'We are on it');
      const first = await connect(customer.token);
      const second = await connect(customer.token);

      await post(customer, '/api/notifications/read', {}).expect(200);

      await next(second, 'notifications.read');
      await next(first, 'notifications.read');

      // Nothing changed this time: no event
      await post(customer, '/api/notifications/read', {}).expect(200);
      await settle();
      expect(count(second, 'notifications.read')).toBe(1);
    });
  });

  describe('bulk ticket changes', () => {
    const openTicket = async (by: Session, subject: string): Promise<string> =>
      (
        await post(by, '/api/tickets', {
          subject,
          description: 'Details',
        }).expect(201)
      ).body.id;

    const assign = (id: string, fields: object) =>
      patch(admin, `/api/tickets/${id}`, fields).expect(200);

    it.each([
      ['deactivated', { isActive: false }],
      ['demoted to customer', { role: 'CUSTOMER' }],
    ])(
      'tells staff and the affected customers once when an agent is %s',
      async (_, change) => {
        const second = await openTicket(customer, 'Second ticket');
        await assign(ticketId, { assigneeId: agent.id });
        await assign(second, { assigneeId: agent.id });
        const bystander = await makeUser(admin, 'CUSTOMER');
        await openTicket(bystander, 'Not assigned to the agent');
        const staff = await connect(admin.token);
        const mine = await connect(customer.token);
        const other = await connect(bystander.token);

        await patch(admin, `/api/users/${agent.id}`, change).expect(200);

        await next(staff, 'tickets.changed');
        await next(mine, 'tickets.changed');
        await settle();
        expect(count(staff, 'tickets.changed')).toBe(1);
        expect(count(mine, 'tickets.changed')).toBe(1);
        expect(other.events).toEqual([]);
      },
    );

    it('tells only staff when a deleted team leaves tickets behind', async () => {
      const { body: team } = await post(admin, '/api/teams', {
        name: 'Billing',
      }).expect(201);
      await assign(ticketId, { teamId: team.id });
      const staff = await connect(agent.token);
      const mine = await connect(customer.token);
      const outsider = await connect((await registerOrg('Other')).token);

      await del(admin, `/api/teams/${team.id}`).expect(204);

      await next(staff, 'tickets.changed');
      await settle();
      expect(mine.events).toEqual([]);
      expect(outsider.events).toEqual([]);
    });

    it('says nothing when no ticket changed', async () => {
      const { body: team } = await post(admin, '/api/teams', {
        name: 'Empty',
      }).expect(201);
      const staff = await connect(admin.token);

      await del(admin, `/api/teams/${team.id}`).expect(204);
      await patch(admin, `/api/users/${agent.id}`, { isActive: false }).expect(
        200,
      );

      await settle();
      expect(staff.events).toEqual([]);
    });
  });

  describe('closing sockets', () => {
    it('disconnects a user who is deactivated', async () => {
      const live = await connect(customer.token);
      const closed = new Promise<string>((resolve) =>
        live.socket.once('disconnect', resolve),
      );

      await patch(admin, `/api/users/${customer.id}`, {
        isActive: false,
      }).expect(200);

      expect(await closed).toBe('io server disconnect');
      expect(await refused(customer.token)).toBe('unauthorized');
    });

    it('disconnects a socket when its access token expires', async () => {
      const token = await signToken(customer.id, 2);
      const live = await connect(token);
      expect(live.socket.connected).toBe(true);
      const started = Date.now();

      const reason = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Still open')), 6000);
        live.socket.once('disconnect', (why) => {
          clearTimeout(timer);
          resolve(why);
        });
      });

      expect(reason).toBe('io server disconnect');
      expect(Date.now() - started).toBeLessThan(4000);
    });
  });
});

// The app signs access tokens with these (src/auth/auth.module.ts); the e2e
// config sets the secret.
/**
 * An access token with a chosen lifetime (seconds; negative: already expired).
 * Issuer and audience must match src/auth/auth.module.ts.
 */
const signToken = (userId: string, expiresIn: number): Promise<string> =>
  new JwtService({ secret: process.env['JWT_ACCESS_SECRET']! }).signAsync(
    { sub: userId },
    {
      algorithm: 'HS256',
      issuer: 'resolveai',
      audience: 'resolveai-api',
      expiresIn,
    },
  );
