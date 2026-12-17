import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  Role,
  TicketEventType,
  TicketStatus,
} from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { isManager, STAFF_ROLES } from '../common/roles.js';
import type { NotificationDto } from '../notifications/notification.dto.js';
import {
  type TicketInfo,
  TicketNotifier,
} from '../notifications/ticket-notifier.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TriageQueue } from '../triage/triage-queue.js';
import { lockTicketRow, ticketScope } from './ticket-access.js';
import {
  ACTIVE_STATUSES,
  canTransition,
  statusTimestamps,
} from './ticket-status.js';
import type {
  CreateTicketInput,
  ListTicketsQuery,
  UpdateTicketInput,
} from './tickets.schemas.js';

/** How other people appear on a ticket. No email: customers see this too. */
export const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  role: true,
} as const satisfies Prisma.UserSelect;

const ticketListSelect = {
  id: true,
  number: true,
  subject: true,
  status: true,
  priority: true,
  category: true,
  createdAt: true,
  updatedAt: true,
  customer: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  assignee: { select: personSelect },
  team: { select: { id: true, name: true } },
} as const satisfies Prisma.TicketSelect;

const ticketDetailSelect = {
  ...ticketListSelect,
  description: true,
  firstResponseAt: true,
  resolvedAt: true,
  closedAt: true,
  /** What AI triage suggested, and what it applied (staff only) */
  triage: {
    select: {
      category: true,
      priority: true,
      team: { select: { id: true, name: true } },
      summary: true,
      reason: true,
      appliedCategory: true,
      appliedPriority: true,
      appliedTeam: true,
      createdAt: true,
    },
  },
  events: {
    select: {
      id: true,
      type: true,
      fromValue: true,
      toValue: true,
      createdAt: true,
      actor: { select: personSelect },
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.TicketSelect;

type TicketListItem = Prisma.TicketGetPayload<{
  select: typeof ticketListSelect;
}>;
type TicketDetail = Prisma.TicketGetPayload<{
  select: typeof ticketDetailSelect;
}>;

/** The history a customer sees: progress on their ticket, not internal triage. */
const CUSTOMER_EVENTS: ReadonlySet<TicketEventType> = new Set([
  TicketEventType.CREATED,
  TicketEventType.STATUS_CHANGED,
  TicketEventType.ASSIGNEE_CHANGED,
]);

/**
 * Teams, categories and AI triage are internal routing (e.g. "VIP &
 * Enterprise"), so customers don't see them, nor priority, team and category
 * changes in the history. They still see the current priority, who is
 * handling it and its status.
 */
function forViewer(actor: AuthUser, ticket: TicketListItem): TicketListItem;
function forViewer(actor: AuthUser, ticket: TicketDetail): TicketDetail;
function forViewer(
  actor: AuthUser,
  ticket: TicketListItem | TicketDetail,
): TicketListItem | TicketDetail {
  if (actor.role !== Role.CUSTOMER) return ticket;
  if (!('events' in ticket)) return { ...ticket, team: null, category: null };
  return {
    ...ticket,
    team: null,
    category: null,
    triage: null,
    events: ticket.events.filter((e) => CUSTOMER_EVENTS.has(e.type)),
  };
}

type NewEvent = Pick<
  Prisma.TicketEventCreateManyInput,
  'type' | 'fromValue' | 'toValue'
>;

const fullName = (user: { firstName: string; lastName: string } | null) =>
  user ? `${user.firstName} ${user.lastName}` : null;

/** Who the ticket concerns, for notifications. Read before forViewer() hides the team. */
const toTicketInfo = (
  organizationId: string,
  ticket: TicketDetail,
): TicketInfo => ({
  id: ticket.id,
  number: ticket.number,
  subject: ticket.subject,
  organizationId,
  customerId: ticket.customer.id,
  assigneeId: ticket.assignee?.id ?? null,
  teamId: ticket.team?.id ?? null,
});

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly triage: TriageQueue,
    private readonly notifier: TicketNotifier,
  ) {}

  async create(actor: AuthUser, input: CreateTicketInput) {
    const isCustomer = actor.role === Role.CUSTOMER;
    if (
      isCustomer &&
      (input.priority || input.customerId || input.assigneeId || input.teamId)
    ) {
      throw new ForbiddenException(
        'Customers can only set the subject and description',
      );
    }

    if (!isCustomer && !input.customerId) {
      throw new BadRequestException(
        'customerId is required when staff open a ticket',
      );
    }
    if (input.assigneeId) this.assertCanAssign(actor, null, input.assigneeId);

    const { ticket, info, notices } = await this.prisma.$transaction(
      async (tx) => {
        // Customers open tickets for themselves; staff open them for a customer
        const customerId = input.customerId ?? actor.id;
        if (!isCustomer) await this.lockCustomer(tx, actor, customerId);
        if (input.assigneeId) {
          await this.lockAssignee(tx, actor, input.assigneeId);
        }
        if (input.teamId) await this.lockTeam(tx, actor, input.teamId);

        const number = await this.nextTicketNumber(tx, actor.organizationId);
        const ticket = await tx.ticket.create({
          data: {
            number,
            subject: input.subject,
            description: input.description,
            priority: input.priority,
            organizationId: actor.organizationId,
            customerId,
            assigneeId: input.assigneeId,
            teamId: input.teamId,
            events: {
              create: { type: TicketEventType.CREATED, actorId: actor.id },
            },
          },
          select: ticketDetailSelect,
        });
        const info = toTicketInfo(actor.organizationId, ticket);
        const notices = [
          ...(await this.notifier.assigned(tx, actor, info)),
          ...(ticket.team
            ? await this.notifier.routed(tx, actor, info, ticket.team.name)
            : []),
        ];
        return { ticket: forViewer(actor, ticket), info, notices };
      },
    );
    // After commit, so the job and the clients always find the ticket
    this.notifier.publish(info, notices, true);
    await this.triage.triage(ticket.id);
    return ticket;
  }

  /** Newest first. UUIDv7 ids are time-ordered, so `id < cursor` pages backwards. */
  async list(actor: AuthUser, query: ListTicketsQuery) {
    const filters: Prisma.TicketWhereInput = {
      status: query.status && { in: query.status },
      priority: query.priority,
      category: query.category === 'none' ? null : query.category,
      teamId: query.teamId,
      customerId: query.customerId,
      assigneeId:
        query.assigneeId === 'me'
          ? actor.id
          : query.assigneeId === 'none'
            ? null
            : query.assigneeId,
      ...(query.search && { OR: this.searchFilter(query.search) }),
      ...(query.cursor && { id: { lt: query.cursor } }),
    };

    const rows = await this.prisma.ticket.findMany({
      // AND keeps the access scope from being overridden by a filter
      where: { AND: [ticketScope(actor), filters] },
      select: ticketListSelect,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      data: page.map((ticket) => forViewer(actor, ticket)),
      nextCursor: hasMore ? page.at(-1)!.id : null,
    };
  }

  /** Counts for the dashboard. */
  async summary(actor: AuthUser) {
    const scope = ticketScope(actor);
    const active = { in: [...ACTIVE_STATUSES] };

    const [grouped, assignedToMe, unassigned] = await Promise.all([
      this.prisma.ticket.groupBy({
        by: ['status'],
        where: scope,
        _count: { _all: true },
      }),
      this.prisma.ticket.count({
        where: { ...scope, assigneeId: actor.id, status: active },
      }),
      this.prisma.ticket.count({
        where: { ...scope, assigneeId: null, status: active },
      }),
    ]);

    const byStatus = Object.fromEntries(
      Object.values(TicketStatus).map((status) => [status, 0]),
    ) as Record<TicketStatus, number>;
    for (const group of grouped) byStatus[group.status] = group._count._all;

    return { byStatus, assignedToMe, unassigned };
  }

  async findOne(actor: AuthUser, id: string) {
    // Prisma loads relations in separate queries. One snapshot for all of them,
    // or a save in between would show a triage or event without its change.
    // A callback, because Prisma ignores isolationLevel for a list of one query
    const ticket = await this.prisma.$transaction(
      (tx) =>
        tx.ticket.findFirst({
          where: { id, ...ticketScope(actor) },
          select: ticketDetailSelect,
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (!ticket) throw new NotFoundException('Ticket not found');
    return forViewer(actor, ticket);
  }

  async update(actor: AuthUser, id: string, input: UpdateTicketInput) {
    if (actor.role === Role.CUSTOMER) {
      const onlyClosing =
        Object.keys(input).length === 1 && input.status === TicketStatus.CLOSED;
      if (!onlyClosing) {
        throw new ForbiddenException('Customers can only close their tickets');
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockTicket(tx, actor, id);
      const data: Prisma.TicketUncheckedUpdateInput = {};
      const events: NewEvent[] = [];
      let routedTo: string | null = null;

      if (input.subject !== undefined && input.subject !== current.subject) {
        data.subject = input.subject;
      }

      if (input.status && input.status !== current.status) {
        if (!canTransition(current.status, input.status)) {
          throw new ConflictException(
            `Cannot change status from ${current.status} to ${input.status}`,
          );
        }
        data.status = input.status;
        Object.assign(
          data,
          statusTimestamps(input.status, current, new Date()),
        );
        events.push({
          type: TicketEventType.STATUS_CHANGED,
          fromValue: current.status,
          toValue: input.status,
        });
      }

      if (input.priority && input.priority !== current.priority) {
        data.priority = input.priority;
        events.push({
          type: TicketEventType.PRIORITY_CHANGED,
          fromValue: current.priority,
          toValue: input.priority,
        });
      }

      if (input.category !== undefined && input.category !== current.category) {
        data.category = input.category;
        events.push({
          type: TicketEventType.CATEGORY_CHANGED,
          fromValue: current.category,
          toValue: input.category,
        });
      }

      if (
        input.assigneeId !== undefined &&
        input.assigneeId !== current.assigneeId
      ) {
        this.assertCanAssign(actor, current.assigneeId, input.assigneeId);
        const next = input.assigneeId
          ? await this.lockAssignee(tx, actor, input.assigneeId)
          : null;
        data.assigneeId = input.assigneeId;
        events.push({
          type: TicketEventType.ASSIGNEE_CHANGED,
          fromValue: fullName(current.assignee),
          toValue: fullName(next),
        });
      }

      if (input.teamId !== undefined && input.teamId !== current.teamId) {
        const next = input.teamId
          ? await this.lockTeam(tx, actor, input.teamId)
          : null;
        data.teamId = input.teamId;
        routedTo = next?.name ?? null;
        events.push({
          type: TicketEventType.TEAM_CHANGED,
          fromValue: current.team?.name ?? null,
          toValue: next?.name ?? null,
        });
      }

      if (Object.keys(data).length > 0) {
        await tx.ticket.update({ where: { id }, data });
      }
      if (events.length > 0) {
        await tx.ticketEvent.createMany({
          data: events.map((e) => ({ ...e, ticketId: id, actorId: actor.id })),
        });
      }
      const ticket = await tx.ticket.findUniqueOrThrow({
        where: { id },
        select: ticketDetailSelect,
      });

      const info = toTicketInfo(actor.organizationId, ticket);
      const notices: NotificationDto[] = [];
      if (data.assigneeId) {
        notices.push(...(await this.notifier.assigned(tx, actor, info)));
      }
      if (routedTo) {
        notices.push(
          ...(await this.notifier.routed(tx, actor, info, routedTo)),
        );
      }
      if (data.status) {
        notices.push(
          ...(await this.notifier.statusChanged(
            tx,
            actor,
            info,
            input.status!,
          )),
        );
      }
      // Customers don't see teams and categories, so those changes are staff-only
      const customerCanSee = [
        'subject',
        'status',
        'priority',
        'assigneeId',
      ].some((field) => field in data);
      return {
        ticket: forViewer(actor, ticket),
        info,
        notices,
        changed: Object.keys(data).length > 0,
        customerCanSee,
      };
    });

    if (result.changed) {
      this.notifier.publish(result.info, result.notices, result.customerCanSee);
    }
    return result.ticket;
  }

  private searchFilter(search: string): Prisma.TicketWhereInput[] {
    const filters: Prisma.TicketWhereInput[] = [
      { subject: { contains: search, mode: 'insensitive' } },
    ];
    const number = /^#?(\d{1,9})$/.exec(search);
    if (number) filters.push({ number: Number(number[1]) });
    return filters;
  }

  /** Loads the ticket for an update, holding its row lock. */
  private async lockTicket(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
  ) {
    await lockTicketRow(tx, actor, id);
    const ticket = await tx.ticket.findFirst({
      where: { id, ...ticketScope(actor) },
      select: {
        subject: true,
        status: true,
        priority: true,
        category: true,
        assigneeId: true,
        teamId: true,
        resolvedAt: true,
        assignee: { select: { firstName: true, lastName: true } },
        team: { select: { name: true } },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  /**
   * Managers assign anyone. Agents pick up unassigned tickets for themselves
   * and can hand back their own, but can't take a colleague's ticket.
   */
  private assertCanAssign(
    actor: AuthUser,
    current: string | null,
    next: string | null,
  ): void {
    if (isManager(actor.role)) return;
    const pickingUp = current === null && next === actor.id;
    const handingBack = current === actor.id && next === null;
    if (pickingUp || handingBack) return;
    // Usually two agents clicking "Assign to me" at once: the other one won
    if (next === actor.id) {
      throw new ConflictException('Someone else already picked up this ticket');
    }
    throw new ForbiddenException(
      'Agents can only take unassigned tickets or unassign themselves',
    );
  }

  /**
   * Hands out the next ticket number. The UPDATE locks the organization row
   * until commit, so concurrent tickets queue here and never share a number,
   * and a rolled-back ticket gives its number back.
   */
  private async nextTicketNumber(
    tx: Prisma.TransactionClient,
    organizationId: string,
  ): Promise<number> {
    const [row] = await tx.$queryRaw<{ ticket_sequence: number }[]>`
      UPDATE organizations SET ticket_sequence = ticket_sequence + 1
      WHERE id = ${organizationId}::uuid
      RETURNING ticket_sequence`;
    return row!.ticket_sequence;
  }

  // The lookups below check a referenced row and lock it (FOR SHARE) until
  // the ticket transaction commits, so it can't be deleted, deactivated or
  // demoted between the check and the write.

  private async lockAssignee(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
  ) {
    const user = await this.lockUser(tx, actor, id, [...STAFF_ROLES]);
    if (!user) {
      throw new BadRequestException(
        'Assignee must be an active staff member of your organization',
      );
    }
    return user;
  }

  private async lockCustomer(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
  ): Promise<void> {
    const customer = await this.lockUser(tx, actor, id, [Role.CUSTOMER]);
    if (!customer) {
      throw new BadRequestException(
        'customerId must be an active customer in your organization',
      );
    }
  }

  private async lockUser(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
    roles: Role[],
  ): Promise<{ firstName: string; lastName: string } | null> {
    const [user] = await tx.$queryRaw<
      { firstName: string; lastName: string }[]
    >`
      SELECT first_name AS "firstName", last_name AS "lastName" FROM users
      WHERE id = ${id}::uuid
        AND organization_id = ${actor.organizationId}::uuid
        AND is_active
        AND role::text = ANY(${roles}::text[])
      FOR SHARE`;
    return user ?? null;
  }

  private async lockTeam(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
  ): Promise<{ name: string }> {
    const [team] = await tx.$queryRaw<{ name: string }[]>`
      SELECT name FROM teams
      WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid
      FOR SHARE`;
    if (!team) throw new BadRequestException('Team not found');
    return team;
  }
}
