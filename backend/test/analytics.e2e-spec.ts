import { useApp, UNKNOWN_ID, type Session } from './support/harness.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** UTC midnight today. */
const today = () => {
  const n = new Date();
  return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
};
/** `daysAgo` days before today (UTC) at hh:mm; noon by default. */
const at = (daysAgo: number, hours = 12, minutes = 0) =>
  new Date(today() - daysAgo * DAY + hours * HOUR + minutes * MIN);
/** The UTC calendar day of that moment, YYYY-MM-DD. */
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

describe('Analytics (e2e)', () => {
  const { http, prisma, registerOrg, makeUser, get } = useApp();

  let admin: Session;
  let manager: Session;
  let agent: Session;
  let customer: Session;
  let orgId: string;
  let seq = 0;

  const orgOf = async (s: Session) =>
    (await prisma().user.findUniqueOrThrow({ where: { id: s.id } }))
      .organizationId;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    manager = await makeUser(admin, 'MANAGER');
    agent = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
    orgId = await orgOf(admin);
  });

  type TicketFields = Partial<{
    createdAt: Date;
    status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_ON_CUSTOMER' | 'RESOLVED';
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    category: 'BILLING' | 'ACCOUNT' | 'TECHNICAL' | 'SHIPPING' | 'OTHER' | null;
    assigneeId: string | null;
    teamId: string | null;
    firstResponseAt: Date | null;
    resolvedAt: Date | null;
  }>;

  const makeTicket = (
    fields: TicketFields = {},
    org = orgId,
    customerId = customer.id,
  ) =>
    prisma().ticket.create({
      data: {
        number: ++seq,
        subject: 'Printer is broken',
        description: 'It makes noise',
        organizationId: org,
        customerId,
        createdAt: at(2),
        ...fields,
      },
    });

  const makeTeam = (name: string, org = orgId) =>
    prisma().team.create({ data: { name, organizationId: org } });

  const overview = async (query = '', as: Session = manager) =>
    (await get(as, `/api/analytics/overview${query}`).expect(200)).body;

  describe('access', () => {
    it('answers 401 without a token', async () => {
      await http().get('/api/analytics/overview').expect(401);
    });

    it('answers 403 for agents and customers', async () => {
      await get(agent, '/api/analytics/overview').expect(403);
      await get(customer, '/api/analytics/overview').expect(403);
    });

    it('answers 200 for managers and admins', async () => {
      await get(manager, '/api/analytics/overview').expect(200);
      await get(admin, '/api/analytics/overview').expect(200);
    });
  });

  describe('validation', () => {
    it('answers 400 for bad days, time zone or team id', async () => {
      for (const query of [
        'days=5',
        'days=abc',
        'tz=Mars/Base',
        'teamId=not-a-uuid',
      ]) {
        await get(manager, `/api/analytics/overview?${query}`).expect(400);
      }
    });

    it('defaults to 30 days in UTC', async () => {
      const body = await overview();
      expect(body.range).toMatchObject({ days: 30, tz: 'UTC' });
      expect(body.daily).toHaveLength(30);
      expect(new Date(body.range.to).getTime() % DAY).toBe(0);
    });

    it('accepts a team that has no tickets', async () => {
      const body = await overview(`?teamId=${UNKNOWN_ID}`);
      expect(body.current.created).toBe(0);
    });
  });

  describe('counting', () => {
    it('puts created and resolved tickets in the right period', async () => {
      await makeTicket({ createdAt: at(2), resolvedAt: at(1) });
      await makeTicket({ createdAt: at(4) });
      await makeTicket({ createdAt: at(9), resolvedAt: at(8) });
      // Created before the current window, resolved inside it
      await makeTicket({ createdAt: at(10), resolvedAt: at(3) });
      // Outside both windows
      await makeTicket({ createdAt: at(20), resolvedAt: at(18) });

      const body = await overview('?days=7');
      expect(body.current).toMatchObject({ created: 2, resolved: 2 });
      expect(body.previous).toMatchObject({ created: 2, resolved: 1 });
    });

    it('includes the instant range.from and excludes range.to', async () => {
      const { range } = await overview('?days=7');
      const from = new Date(range.from);
      const to = new Date(range.to);
      expect(to.getTime() - from.getTime()).toBe(7 * DAY);

      await makeTicket({ createdAt: from });
      await makeTicket({ createdAt: new Date(from.getTime() - 1) });
      await makeTicket({ createdAt: to });

      const body = await overview('?days=7');
      expect(body.current.created).toBe(1);
      expect(body.previous.created).toBe(1);
    });

    it('does not count a RESOLVED ticket that has no resolvedAt', async () => {
      await makeTicket({ status: 'RESOLVED' });
      const body = await overview('?days=7');
      expect(body.current).toMatchObject({ created: 1, resolved: 0 });
    });
  });

  describe('time zones', () => {
    it('buckets by local day, so late UTC evenings land on the next day in Colombo', async () => {
      const created = at(3, 20);
      await makeTicket({ createdAt: created });
      const utcDay = dayOf(created);
      const colomboDay = dayOf(new Date(created.getTime() + DAY));

      const utc = await overview('?days=7&tz=UTC');
      const colombo = await overview('?days=7&tz=Asia/Colombo');
      type Day = { day: string; created: number; resolved: number };
      const nonZero = (daily: Day[]) =>
        daily.filter((d) => d.created > 0).map((d) => d.day);
      expect(nonZero(utc.daily)).toEqual([utcDay]);
      expect(nonZero(colombo.daily)).toEqual([colomboDay]);
      expect(colombo.range.tz).toBe('Asia/Colombo');
      expect(utc.current.created).toBe(1);
      expect(colombo.current.created).toBe(1);
    });

    it('returns exactly `days` consecutive days with zeros filled in', async () => {
      await makeTicket({ createdAt: at(2), resolvedAt: at(1) });
      for (const days of [7, 30, 90]) {
        const body = await overview(`?days=${days}`);
        expect(body.daily).toHaveLength(days);
        const sum = (key: 'created' | 'resolved') =>
          body.daily.reduce(
            (total: number, d: Record<string, number>) => total + d[key]!,
            0,
          );
        expect(sum('created')).toBe(1);
        expect(sum('resolved')).toBe(1);
        const dayList: string[] = body.daily.map((d: { day: string }) => d.day);
        expect(dayList[0]).toBe(dayOf(new Date(body.range.from)));
        dayList.slice(1).forEach((day, i) => {
          const prev = Date.parse(dayList[i]!);
          expect(Date.parse(day) - prev).toBe(DAY);
        });
      }
    });
  });

  describe('response and resolution times', () => {
    it('computes the median and 90th percentile', async () => {
      // First responses after 10, 20, 30, 40 and 50 minutes; resolved after
      // 1 to 5 hours: p50 is the middle value, p90 sits 60% between the 4th and 5th
      for (let i = 1; i <= 5; i++) {
        const createdAt = at(2);
        await makeTicket({
          createdAt,
          firstResponseAt: new Date(createdAt.getTime() + i * 10 * MIN),
          resolvedAt: new Date(createdAt.getTime() + i * HOUR),
        });
      }
      // Created, never answered or resolved
      await makeTicket({ createdAt: at(2) });

      const { current, previous } = await overview('?days=7');
      expect(current.created).toBe(6);
      expect(current.responded).toBe(5);
      expect(current.resolved).toBe(5);
      expect(current.firstResponse[0]).toBeCloseTo(1800, 3);
      expect(current.firstResponse[1]).toBeCloseTo(2760, 3);
      expect(current.resolution[0]).toBeCloseTo(10_800, 3);
      expect(current.resolution[1]).toBeCloseTo(16_560, 3);

      expect(previous).toMatchObject({
        created: 0,
        resolved: 0,
        responded: 0,
        firstResponse: null,
        resolution: null,
      });
    });
  });

  describe('backlog', () => {
    it('counts active tickets by status, whatever the window', async () => {
      const answered = at(2, 13);
      await makeTicket({ status: 'OPEN', createdAt: at(40) });
      await makeTicket({
        status: 'IN_PROGRESS',
        createdAt: at(2),
        assigneeId: agent.id,
        firstResponseAt: answered,
      });
      await makeTicket({
        status: 'WAITING_ON_CUSTOMER',
        createdAt: at(60),
        assigneeId: agent.id,
      });
      await makeTicket({ status: 'WAITING_ON_CUSTOMER', createdAt: at(3) });
      await makeTicket({
        status: 'RESOLVED',
        createdAt: at(2),
        resolvedAt: at(1),
      });

      const { backlog } = await overview('?days=7');
      expect(backlog.byStatus).toEqual({
        OPEN: 1,
        IN_PROGRESS: 1,
        WAITING_ON_CUSTOMER: 2,
      });
      expect(backlog.total).toBe(4);
      // OPEN and one of the waiting tickets have nobody assigned
      expect(backlog.unassigned).toBe(2);
    });

    it('ignores tickets waiting on the customer for the oldest unanswered one', async () => {
      const oldestOpen = at(5);
      await makeTicket({ status: 'WAITING_ON_CUSTOMER', createdAt: at(50) });
      await makeTicket({ status: 'OPEN', createdAt: oldestOpen });
      await makeTicket({ status: 'IN_PROGRESS', createdAt: at(1) });
      // Older, but already answered
      await makeTicket({
        status: 'IN_PROGRESS',
        createdAt: at(30),
        firstResponseAt: at(29),
      });

      const { backlog } = await overview('?days=7');
      expect(new Date(backlog.oldestUnansweredAt).getTime()).toBe(
        oldestOpen.getTime(),
      );
    });

    it('has no oldest unanswered ticket when only customer-waiting ones are unanswered', async () => {
      await makeTicket({ status: 'WAITING_ON_CUSTOMER', createdAt: at(5) });
      const { backlog } = await overview('?days=7');
      expect(backlog.total).toBe(1);
      expect(backlog.oldestUnansweredAt).toBeNull();
    });
  });

  describe('breakdown', () => {
    it('counts the current window by category and priority', async () => {
      await makeTicket({ category: 'BILLING', priority: 'HIGH' });
      await makeTicket({ category: 'BILLING', priority: 'HIGH' });
      await makeTicket({ category: 'TECHNICAL', priority: 'MEDIUM' });
      await makeTicket({ category: null, priority: 'LOW' });
      // Outside the window
      await makeTicket({
        category: 'SHIPPING',
        priority: 'URGENT',
        createdAt: at(9),
      });

      const body = await overview('?days=7');
      const byCount = <T extends { count: number }>(rows: T[]) =>
        [...rows].sort((a, b) => b.count - a.count);
      expect(byCount(body.byCategory)).toEqual(
        expect.arrayContaining([
          { category: 'BILLING', count: 2 },
          { category: 'TECHNICAL', count: 1 },
          { category: null, count: 1 },
        ]),
      );
      expect(body.byCategory).toHaveLength(3);
      expect(body.byPriority).toHaveLength(3);
      expect(byCount(body.byPriority)).toEqual(
        expect.arrayContaining([
          { priority: 'HIGH', count: 2 },
          { priority: 'MEDIUM', count: 1 },
          { priority: 'LOW', count: 1 },
        ]),
      );
    });
  });

  describe('triage', () => {
    const triage = (
      ticketId: string,
      createdAt: Date,
      fields: {
        category?: 'BILLING' | 'TECHNICAL' | 'OTHER';
        priority?: 'LOW' | 'MEDIUM' | 'HIGH';
        teamId?: string | null;
        applied?: { category: boolean; priority: boolean; team: boolean };
      } = {},
    ) =>
      prisma().ticketTriage.create({
        data: {
          ticketId,
          category: fields.category ?? 'BILLING',
          priority: fields.priority ?? 'MEDIUM',
          teamId: fields.teamId ?? null,
          summary: 'Needs help',
          reason: 'Because',
          model: 'test-model',
          appliedCategory: fields.applied?.category ?? true,
          appliedPriority: fields.applied?.priority ?? true,
          appliedTeam: fields.applied?.team ?? fields.teamId != null,
          createdAt,
        },
      });

    const changed = (
      ticketId: string,
      type: 'CATEGORY_CHANGED' | 'PRIORITY_CHANGED' | 'TEAM_CHANGED',
      actorId: string | null,
      createdAt: Date,
    ) =>
      prisma().ticketEvent.create({
        data: { ticketId, type, actorId, createdAt },
      });

    it('tells overridden suggestions from agreed ones', async () => {
      const t1 = await makeTeam('Billing');
      const t2 = await makeTeam('Technical');
      const created = at(2);
      const triagedAt = new Date(created.getTime() + 5_000);
      const later = new Date(created.getTime() + HOUR);
      const earlier = new Date(created.getTime() + 1_000);

      // A: staff changed category and priority after triage
      const a = await makeTicket({
        createdAt: created,
        category: 'OTHER',
        priority: 'LOW',
        teamId: t1.id,
      });
      await triage(a.id, triagedAt, { priority: 'HIGH', teamId: t1.id });
      await changed(a.id, 'CATEGORY_CHANGED', agent.id, later);
      await changed(a.id, 'PRIORITY_CHANGED', agent.id, later);

      // B: category and priority left alone; staff moved the team
      const b = await makeTicket({
        createdAt: created,
        category: 'BILLING',
        priority: 'MEDIUM',
        teamId: t2.id,
      });
      await triage(b.id, triagedAt, { teamId: t1.id });
      await changed(b.id, 'TEAM_CHANGED', agent.id, later);

      // C: changed by the system (no actor): not an override
      const c = await makeTicket({
        createdAt: created,
        category: 'TECHNICAL',
        priority: 'HIGH',
        teamId: t2.id,
      });
      await triage(c.id, triagedAt, {
        teamId: t1.id,
        applied: { category: true, priority: true, team: false },
      });
      await changed(c.id, 'CATEGORY_CHANGED', null, later);
      await changed(c.id, 'PRIORITY_CHANGED', null, later);
      await changed(c.id, 'TEAM_CHANGED', null, later);

      // D: nothing applied, no team suggested; staff chose the same values
      const d = await makeTicket({
        createdAt: created,
        category: 'BILLING',
        priority: 'LOW',
      });
      await triage(d.id, triagedAt, {
        priority: 'LOW',
        applied: { category: false, priority: false, team: false },
      });
      await changed(d.id, 'CATEGORY_CHANGED', agent.id, later);

      // E: staff changed it before triage ran: not an override
      const e = await makeTicket({
        createdAt: created,
        category: 'BILLING',
        priority: 'MEDIUM',
      });
      await triage(e.id, triagedAt);
      await changed(e.id, 'CATEGORY_CHANGED', agent.id, earlier);

      // F: triaged outside the window
      const f = await makeTicket({ createdAt: at(20), category: 'BILLING' });
      await triage(f.id, at(20));

      const { triage: stats } = await overview('?days=7');
      expect(stats.triaged).toBe(5);
      expect(stats.category).toEqual({
        suggested: 5,
        applied: 4,
        overridden: 1,
        agreed: 3,
      });
      expect(stats.priority).toEqual({
        suggested: 5,
        applied: 4,
        overridden: 1,
        agreed: 3,
      });
      expect(stats.team).toEqual({
        suggested: 3,
        applied: 2,
        overridden: 1,
        agreed: 1,
      });
    });
  });

  describe('team filter', () => {
    it('restricts every section to the team', async () => {
      const t1 = await makeTeam('Billing');
      const t2 = await makeTeam('Technical');
      const mine = await makeTicket({
        teamId: t1.id,
        status: 'OPEN',
        priority: 'HIGH',
        category: 'BILLING',
        resolvedAt: at(1),
      });
      await makeTicket({
        teamId: t2.id,
        status: 'OPEN',
        priority: 'LOW',
        category: 'TECHNICAL',
      });
      await makeTicket({ status: 'OPEN', priority: 'LOW', category: null });
      await prisma().ticketTriage.create({
        data: {
          ticketId: mine.id,
          category: 'BILLING',
          priority: 'HIGH',
          teamId: t1.id,
          summary: 's',
          reason: 'r',
          model: 'm',
          appliedCategory: true,
          appliedPriority: true,
          appliedTeam: true,
          createdAt: at(2),
        },
      });
      await prisma().ticketMessage.createMany({
        data: [
          {
            ticketId: mine.id,
            authorId: agent.id,
            body: 'hi',
            createdAt: at(2),
          },
        ],
      });

      const all = await overview('?days=7');
      expect(all.current.created).toBe(3);
      expect(all.triage.triaged).toBe(1);

      const body = await overview(`?days=7&teamId=${t1.id}`);
      expect(body.current).toMatchObject({ created: 1, resolved: 1 });
      expect(body.backlog.total).toBe(1);
      expect(body.byCategory).toEqual([{ category: 'BILLING', count: 1 }]);
      expect(body.byPriority).toEqual([{ priority: 'HIGH', count: 1 }]);
      expect(body.triage.triaged).toBe(1);

      const other = await overview(`?days=7&teamId=${t2.id}`);
      expect(other.current.created).toBe(1);
      expect(other.triage.triaged).toBe(0);
      const agentRow = other.agents.find(
        (r: { id: string }) => r.id === agent.id,
      );
      expect(agentRow.replies).toBe(0);
    });
  });

  describe('tenant isolation', () => {
    it("never shows another organization's data", async () => {
      const adminB = await registerOrg('Globex');
      const agentB = await makeUser(adminB, 'AGENT');
      const customerB = await makeUser(adminB, 'CUSTOMER');
      const orgB = await orgOf(adminB);
      const teamB = await makeTeam('Billing B', orgB);

      const ticket = await makeTicket(
        {
          status: 'OPEN',
          priority: 'URGENT',
          category: 'BILLING',
          teamId: teamB.id,
          createdAt: at(2),
          firstResponseAt: at(2, 13),
          resolvedAt: at(1),
          assigneeId: agentB.id,
        },
        orgB,
        customerB.id,
      );
      await prisma().ticketMessage.create({
        data: {
          ticketId: ticket.id,
          authorId: agentB.id,
          body: 'hello',
          createdAt: at(2, 13),
        },
      });
      await prisma().ticketEvent.create({
        data: {
          ticketId: ticket.id,
          actorId: agentB.id,
          type: 'STATUS_CHANGED',
          toValue: 'RESOLVED',
          createdAt: at(1),
        },
      });
      await prisma().ticketTriage.create({
        data: {
          ticketId: ticket.id,
          category: 'BILLING',
          priority: 'URGENT',
          teamId: teamB.id,
          summary: 's',
          reason: 'r',
          model: 'm',
          appliedCategory: true,
          appliedPriority: true,
          appliedTeam: true,
          createdAt: at(2),
        },
      });

      const body = await overview('?days=7', manager);
      expect(body.current).toMatchObject({
        created: 0,
        resolved: 0,
        responded: 0,
        firstResponse: null,
        resolution: null,
      });
      expect(body.previous.created).toBe(0);
      expect(body.backlog).toMatchObject({ total: 0, unassigned: 0 });
      expect(body.backlog.oldestUnansweredAt).toBeNull();
      expect(body.byCategory).toEqual([]);
      expect(body.byPriority).toEqual([]);
      expect(body.triage.triaged).toBe(0);
      expect(body.triage.team.suggested).toBe(0);
      expect(
        body.daily.every((d: { created: number }) => d.created === 0),
      ).toBe(true);
      const ids = body.agents.map((r: { id: string }) => r.id);
      expect(ids).toContain(agent.id);
      expect(ids).not.toContain(agentB.id);
      for (const row of body.agents) {
        expect(row).toMatchObject({ replies: 0, resolved: 0, openAssigned: 0 });
      }

      // And the other organization sees its own ticket
      const seenByB = await overview('?days=7', adminB);
      expect(seenByB.current).toMatchObject({ created: 1, resolved: 1 });
      expect(seenByB.agents.map((r: { id: string }) => r.id)).not.toContain(
        agent.id,
      );
    });
  });

  describe('agents', () => {
    it('attributes replies, resolutions and first replies', async () => {
      const agent2 = await makeUser(admin, 'AGENT');
      const x = await makeTicket({
        createdAt: at(2),
        status: 'IN_PROGRESS',
        assigneeId: agent.id,
      });
      const y = await makeTicket({
        createdAt: at(3),
        status: 'OPEN',
        assigneeId: agent2.id,
      });
      const old = await makeTicket({ createdAt: at(20) });

      const say = (
        ticketId: string,
        authorId: string,
        createdAt: Date,
        isInternal = false,
      ) =>
        prisma().ticketMessage.create({
          data: { ticketId, authorId, body: 'text', isInternal, createdAt },
        });
      // Messages are inserted one by one so their ids follow insertion order
      // An internal note by agent2 comes first: not a reply
      await say(x.id, agent2.id, at(2, 12, 5), true);
      // A customer message: not staff
      await say(x.id, customer.id, at(2, 12, 7));
      await say(x.id, agent.id, at(2, 12, 10));
      await say(x.id, agent.id, at(2, 12, 40));
      await say(y.id, agent2.id, at(3, 12, 30));
      // Outside the window
      await say(old.id, agent2.id, at(20, 12, 30));

      const resolveEvent = (ticketId: string, actorId: string | null) =>
        prisma().ticketEvent.create({
          data: {
            ticketId,
            actorId,
            type: 'STATUS_CHANGED',
            fromValue: 'IN_PROGRESS',
            toValue: 'RESOLVED',
            createdAt: at(1),
          },
        });
      // Resolved twice (reopened in between) counts the ticket once
      await resolveEvent(x.id, agent.id);
      await resolveEvent(x.id, agent.id);
      // Resolved by the system: nobody gets credit
      await resolveEvent(y.id, null);
      // Another status change by agent2 isn't a resolution
      await prisma().ticketEvent.create({
        data: {
          ticketId: y.id,
          actorId: agent2.id,
          type: 'STATUS_CHANGED',
          fromValue: 'OPEN',
          toValue: 'IN_PROGRESS',
          createdAt: at(1),
        },
      });

      const { agents } = await overview('?days=7');
      const row = (id: string) =>
        agents.find((r: { id: string }) => r.id === id);

      expect(row(agent.id)).toMatchObject({
        replies: 2,
        resolved: 1,
        openAssigned: 1,
        firstResponses: 1,
      });
      expect(row(agent.id).firstResponseP50).toBeCloseTo(600, 3);
      expect(row(agent2.id)).toMatchObject({
        replies: 1,
        resolved: 0,
        openAssigned: 1,
        firstResponses: 1,
      });
      expect(row(agent2.id).firstResponseP50).toBeCloseTo(1800, 3);
      // Managers and admins who handled nothing stay off the list
      expect(row(manager.id)).toBeUndefined();
      expect(row(admin.id)).toBeUndefined();
      expect(row(customer.id)).toBeUndefined();
      // Sorted by resolved, then replies
      expect(agents[0].id).toBe(agent.id);
    });

    it('lists idle agents, and managers once they handle tickets', async () => {
      const before = await overview('?days=7');
      expect(before.agents.map((r: { id: string }) => r.id)).toEqual([
        agent.id,
      ]);
      expect(before.agents[0]).toMatchObject({
        replies: 0,
        resolved: 0,
        openAssigned: 0,
        firstResponses: 0,
        firstResponseP50: null,
      });

      const t = await makeTicket({ status: 'OPEN', assigneeId: manager.id });
      const after = await overview('?days=7');
      const ids = after.agents.map((r: { id: string }) => r.id);
      expect(ids).toContain(manager.id);
      expect(
        after.agents.find((r: { id: string }) => r.id === manager.id),
      ).toMatchObject({ openAssigned: 1 });
      expect(t.id).toBeTruthy();
    });
  });
});
