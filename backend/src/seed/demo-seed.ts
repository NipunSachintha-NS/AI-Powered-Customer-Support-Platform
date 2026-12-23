/**
 * Demo data: an organization with staff, teams, customers and 90 days of
 * ticket history (replies, status changes, AI triage), so the analytics
 * dashboard and the ticket views have something to show.
 *
 *   npm run db:seed
 *
 * Re-running replaces the demo organization; nothing else is touched.
 * Refuses to run in production. Writes straight to the database (history
 * can't be backdated through the API), keeping the app's invariants: ticket
 * numbers, firstResponseAt/resolvedAt/closedAt, and ids that sort in time order.
 */
import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  Role,
  TicketCategory,
  TicketEventType,
  TicketPriority,
  TicketStatus,
  type Prisma,
} from '../generated/prisma/client.js';

const ORG_SLUG = 'acme-demo';
const PASSWORD = 'password123';
const DAYS = 90;

// A seeded random generator: the same data on every run
let state = 20261213;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(items: readonly T[]): T =>
  items[Math.floor(random() * items.length)]!;
const chance = (p: number) => random() < p;
function weighted<T>(entries: readonly [T, number][]): T {
  let r = random() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [value, weight] of entries) {
    if ((r -= weight) <= 0) return value;
  }
  return entries.at(-1)![0];
}
/** Skewed towards `typical`, with a long tail up to `max` (minutes). */
const delay = (typical: number, max: number) =>
  Math.min(max, typical * Math.exp((random() - 0.35) * 2.2));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A UUIDv7 for a given time, so ids sort like the history they record. */
function uuidv7(at: number): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(at, 0, 6);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const SUBJECTS: Record<TicketCategory, string[]> = {
  BILLING: [
    'Charged twice for my order',
    'Refund has not arrived yet',
    'Invoice shows the wrong VAT number',
    'Card declined at checkout',
    'How do I change my billing plan?',
    'Unexpected charge on my statement',
  ],
  ACCOUNT: [
    'Password reset email never came',
    'Cannot sign in after changing my email',
    'Please delete my account',
    'Two-factor code is not accepted',
    'How do I add a teammate?',
  ],
  TECHNICAL: [
    'Export to CSV does nothing',
    'App crashes when I upload a photo',
    'Dashboard is very slow to load',
    'Sync stopped working this morning',
    'Error 500 when saving settings',
    'Webhook deliveries are failing',
  ],
  SHIPPING: [
    'Where is my parcel?',
    'Package arrived damaged',
    'Can I change my delivery address?',
    'Tracking number does not work',
  ],
  FEEDBACK: [
    'Love the new editor!',
    'Suggestion: dark mode',
    'The mobile app could be faster',
  ],
  OTHER: ['Question about your company', 'Partnership enquiry'],
};

const STAFF_REPLIES = [
  'Thanks for reaching out! I am looking into this now.',
  'Sorry about that. I have checked your account and found the problem.',
  'Thanks for the details. Could you send a screenshot of what you see?',
  'Good news: this is fixed now. Could you try again and let me know?',
  'I have passed this to our engineers and will update you as soon as I hear back.',
];
const CUSTOMER_REPLIES = [
  'Thanks, that worked!',
  'Here is the screenshot you asked for.',
  'Still not working for me, unfortunately.',
  'Great, thank you for the quick help.',
];

interface Person {
  id: string;
  firstName: string;
  lastName: string;
}
const nameOf = (p: Person) => `${p.firstName} ${p.lastName}`;

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('The demo seed never runs in production');
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  try {
    await prisma.organization.deleteMany({ where: { slug: ORG_SLUG } });
    const passwordHash = await hash(PASSWORD);
    const now = Date.now();
    const start = now - DAYS * 24 * HOUR;

    const org = await prisma.organization.create({
      data: { name: 'Acme Support (demo)', slug: ORG_SLUG },
    });

    const person = (
      firstName: string,
      lastName: string,
      role: Role,
      email: string,
    ): Prisma.UserCreateManyInput & Person => ({
      id: uuidv7(start - 30 * 24 * HOUR + Math.floor(random() * HOUR)),
      firstName,
      lastName,
      role,
      email,
      passwordHash,
      organizationId: org.id,
    });
    const admin = person('Ada', 'Lovelace', Role.ADMIN, 'admin@resolveai.com');
    const manager = person(
      'Mia',
      'Wong',
      Role.MANAGER,
      'manager@resolveai.com',
    );
    type Seeded = Prisma.UserCreateManyInput & Person;
    const agents: [Seeded, Seeded, Seeded, Seeded] = [
      person('Grace', 'Hopper', Role.AGENT, 'agent@resolveai.com'),
      person('Alan', 'Turing', Role.AGENT, 'alan@resolveai.com'),
      person('Katherine', 'Johnson', Role.AGENT, 'katherine@resolveai.com'),
      person('Linus', 'Park', Role.AGENT, 'linus@resolveai.com'),
    ];
    const customerNames = [
      ['Cara', 'Diaz'],
      ['Omar', 'Haddad'],
      ['Lena', 'Fischer'],
      ['Ravi', 'Patel'],
      ['Sofia', 'Rossi'],
      ['Kenji', 'Sato'],
      ['Amara', 'Okafor'],
      ['Lucas', 'Martin'],
      ['Nina', 'Kowalski'],
      ['Tom', 'Becker'],
      ['Ines', 'Silva'],
      ['Yusuf', 'Demir'],
      ['Hana', 'Kim'],
      ['Leo', 'Novak'],
      ['Maya', 'Cohen'],
      ['Ethan', 'Brown'],
    ] as const;
    const customers = customerNames.map(([first, last], i) =>
      person(
        first,
        last,
        Role.CUSTOMER,
        i === 0
          ? 'customer@resolveai.com'
          : `${first.toLowerCase()}@customer.test`,
      ),
    );
    await prisma.user.createMany({
      data: [admin, manager, ...agents, ...customers],
    });

    const [grace, alan, katherine, linus] = agents;
    const teams = {
      billing: { id: uuidv7(start), name: 'Billing', members: [grace, alan] },
      technical: {
        id: uuidv7(start + 1),
        name: 'Technical support',
        members: [katherine, linus],
      },
      accounts: {
        id: uuidv7(start + 2),
        name: 'Accounts',
        members: [alan, linus],
      },
    };
    await prisma.team.createMany({
      data: Object.values(teams).map((t) => ({
        id: t.id,
        name: t.name,
        organizationId: org.id,
      })),
    });
    await prisma.teamMember.createMany({
      data: Object.values(teams).flatMap((t) =>
        t.members.map((m) => ({ teamId: t.id, userId: m.id })),
      ),
    });
    const teamFor: Partial<Record<TicketCategory, typeof teams.billing>> = {
      BILLING: teams.billing,
      TECHNICAL: teams.technical,
      SHIPPING: teams.billing,
      ACCOUNT: teams.accounts,
    };

    const tickets: Prisma.TicketCreateManyInput[] = [];
    const messages: Prisma.TicketMessageCreateManyInput[] = [];
    const events: Prisma.TicketEventCreateManyInput[] = [];
    const triages: Prisma.TicketTriageCreateManyInput[] = [];

    // Busier on weekdays, and slowly growing: what a real queue looks like
    const opened: number[] = [];
    for (let day = 0; day < DAYS; day++) {
      const date = new Date(start + day * 24 * HOUR);
      const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
      const count = Math.round(
        (weekend ? 2 : 5) + (day / DAYS) * 3 + random() * 3,
      );
      for (let i = 0; i < count; i++) {
        const at = start + day * 24 * HOUR + (7 + random() * 12) * HOUR;
        if (at < now - 10 * MINUTE) opened.push(at);
      }
    }
    opened.sort((a, b) => a - b);

    opened.forEach((createdAt, index) => {
      const id = uuidv7(createdAt);
      const category = weighted<TicketCategory>([
        ['BILLING', 30],
        ['TECHNICAL', 30],
        ['ACCOUNT', 18],
        ['SHIPPING', 12],
        ['FEEDBACK', 6],
        ['OTHER', 4],
      ]);
      const priority = weighted<TicketPriority>(
        category === 'FEEDBACK'
          ? [['LOW', 1]]
          : [
              ['LOW', 20],
              ['MEDIUM', 50],
              ['HIGH', 22],
              ['URGENT', 8],
            ],
      );
      const customer = pick(customers);
      const team = teamFor[category] ?? null;
      const assignee = team ? pick(team.members) : pick(agents);
      const ageHours = (now - createdAt) / HOUR;

      const event = (
        at: number,
        type: TicketEventType,
        actor: Person | null,
        fromValue: string | null = null,
        toValue: string | null = null,
      ) =>
        events.push({
          id: uuidv7(at),
          ticketId: id,
          actorId: actor?.id ?? null,
          type,
          fromValue,
          toValue,
          createdAt: new Date(at),
        });
      const message = (at: number, author: Person, body: string) =>
        messages.push({
          id: uuidv7(at),
          ticketId: id,
          authorId: author.id,
          body,
          createdAt: new Date(at),
        });

      event(createdAt, TicketEventType.CREATED, customer);

      // AI triage, seconds after creation, for most tickets. Usually right;
      // when it's wrong, the agent corrects it later (an override)
      const triagedAt = createdAt + 4000 + random() * 4000;
      const triaged = chance(0.85);
      const aiCategory =
        triaged && chance(0.12)
          ? pick(Object.values(TicketCategory))
          : category;
      const aiPriority =
        triaged && chance(0.22)
          ? pick(Object.values(TicketPriority))
          : priority;
      const aiTeam = triaged ? (teamFor[aiCategory] ?? null) : null;
      if (triaged) {
        triages.push({
          ticketId: id,
          category: aiCategory,
          priority: aiPriority,
          teamId: aiTeam?.id ?? null,
          summary: `Customer needs help: ${pick(SUBJECTS[category]).toLowerCase()}.`,
          reason:
            priority === 'URGENT'
              ? 'The customer cannot use the product.'
              : 'A normal request with a workaround.',
          model: 'gpt-5.4-mini',
          appliedCategory: true,
          appliedPriority: true,
          appliedTeam: aiTeam !== null,
          createdAt: new Date(triagedAt),
        });
        event(triagedAt, TicketEventType.TRIAGED, null);
      }

      // Picked up and answered: urgent ones fastest
      const typical = { URGENT: 12, HIGH: 35, MEDIUM: 90, LOW: 180 }[priority];
      const firstResponseAt = createdAt + delay(typical, 24 * 60) * MINUTE;
      const answered = firstResponseAt < now;
      let status: TicketStatus = TicketStatus.OPEN;
      let resolvedAt: number | null = null;
      let closedAt: number | null = null;
      let assigneeId: string | null = null;

      if (answered) {
        assigneeId = assignee.id;
        const pickedUp = firstResponseAt - (1 + random() * 5) * MINUTE;
        event(
          pickedUp,
          TicketEventType.ASSIGNEE_CHANGED,
          assignee,
          null,
          nameOf(assignee),
        );
        // The agent sets what triage didn't, and corrects what it got wrong
        const before = triaged
          ? { category: aiCategory, priority: aiPriority, team: aiTeam }
          : { category: null, priority: TicketPriority.MEDIUM, team: null };
        if (before.category !== category) {
          event(
            pickedUp + 20_000,
            TicketEventType.CATEGORY_CHANGED,
            assignee,
            before.category,
            category,
          );
        }
        if (before.priority !== priority) {
          event(
            pickedUp + 30_000,
            TicketEventType.PRIORITY_CHANGED,
            assignee,
            before.priority,
            priority,
          );
        }
        if (before.team?.id !== team?.id) {
          event(
            pickedUp + 40_000,
            TicketEventType.TEAM_CHANGED,
            assignee,
            before.team?.name ?? null,
            team?.name ?? null,
          );
        }
        event(
          firstResponseAt - 1000,
          TicketEventType.STATUS_CHANGED,
          assignee,
          'OPEN',
          'IN_PROGRESS',
        );
        message(firstResponseAt, assignee, pick(STAFF_REPLIES));
        status = TicketStatus.IN_PROGRESS;

        // Most tickets older than a couple of days are resolved
        const resolveAt = firstResponseAt + delay(10, 96) * HOUR;
        if (resolveAt < now && (ageHours > 48 || chance(0.4)) && chance(0.93)) {
          if (chance(0.5)) {
            const followUp =
              firstResponseAt + (resolveAt - firstResponseAt) * 0.4;
            message(followUp, customer, pick(CUSTOMER_REPLIES));
            message(
              followUp + (resolveAt - followUp) * 0.5,
              assignee,
              pick(STAFF_REPLIES),
            );
          }
          event(
            resolveAt,
            TicketEventType.STATUS_CHANGED,
            assignee,
            'IN_PROGRESS',
            'RESOLVED',
          );
          status = TicketStatus.RESOLVED;
          resolvedAt = resolveAt;
          const closeAt = resolveAt + 72 * HOUR;
          if (closeAt < now && chance(0.7)) {
            event(
              closeAt,
              TicketEventType.STATUS_CHANGED,
              assignee,
              'RESOLVED',
              'CLOSED',
            );
            status = TicketStatus.CLOSED;
            closedAt = closeAt;
          }
        } else if (chance(0.25)) {
          const waitAt = firstResponseAt + 1000;
          event(
            waitAt,
            TicketEventType.STATUS_CHANGED,
            assignee,
            'IN_PROGRESS',
            'WAITING_ON_CUSTOMER',
          );
          status = TicketStatus.WAITING_ON_CUSTOMER;
        }
      }

      const lastActivity = Math.max(
        createdAt,
        answered ? firstResponseAt : 0,
        resolvedAt ?? 0,
        closedAt ?? 0,
      );
      tickets.push({
        id,
        number: index + 1,
        subject: pick(SUBJECTS[category]),
        description: 'Hi, I need some help with this. Thanks in advance!',
        status,
        // Unanswered tickets have what triage gave them, or the defaults
        priority: answered
          ? priority
          : triaged
            ? aiPriority
            : TicketPriority.MEDIUM,
        category: answered ? category : triaged ? aiCategory : null,
        organizationId: org.id,
        customerId: customer.id,
        assigneeId,
        teamId: answered ? (team?.id ?? null) : (aiTeam?.id ?? null),
        firstResponseAt: answered ? new Date(firstResponseAt) : null,
        resolvedAt: resolvedAt ? new Date(resolvedAt) : null,
        closedAt: closedAt ? new Date(closedAt) : null,
        createdAt: new Date(createdAt),
        updatedAt: new Date(lastActivity),
      });
    });

    const chunked = async <T>(
      rows: T[],
      insert: (chunk: T[]) => Promise<unknown>,
    ) => {
      for (let i = 0; i < rows.length; i += 500)
        await insert(rows.slice(i, i + 500));
    };
    await chunked(tickets, (data) => prisma.ticket.createMany({ data }));
    await chunked(triages, (data) => prisma.ticketTriage.createMany({ data }));
    await chunked(messages, (data) =>
      prisma.ticketMessage.createMany({ data }),
    );
    await chunked(events, (data) => prisma.ticketEvent.createMany({ data }));
    await prisma.organization.update({
      where: { id: org.id },
      data: { ticketSequence: tickets.length },
    });

    console.log(
      `Demo organization ready: ${tickets.length} tickets, ${messages.length} replies, ${events.length} events.`,
    );
    console.log(
      `Sign in as admin@resolveai.com (admin), manager@resolveai.com (manager), agent@resolveai.com (agent)`,
    );
    console.log(
      `or customer@resolveai.com (customer). Password for all: ${PASSWORD}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

await main();
