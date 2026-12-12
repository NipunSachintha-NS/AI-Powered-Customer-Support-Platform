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
import { PrismaService } from '../prisma/prisma.service.js';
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

type NewEvent = Pick<
  Prisma.TicketEventCreateManyInput,
  'type' | 'fromValue' | 'toValue'
>;

const fullName = (user: { firstName: string; lastName: string } | null) =>
  user ? `${user.firstName} ${user.lastName}` : null;

@Injectable()
export class TicketsService {
  constructor(private readonly prisma: PrismaService) {}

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

    // Customers open tickets for themselves; staff open them for a customer
    let customerId = actor.id;
    if (!isCustomer) {
      if (!input.customerId) {
        throw new BadRequestException(
          'customerId is required when staff open a ticket',
        );
      }
      await this.assertActiveCustomer(actor, input.customerId);
      customerId = input.customerId;
    }
    if (input.assigneeId) {
      this.assertCanAssign(actor, null, input.assigneeId);
      await this.findAssignee(this.prisma, actor, input.assigneeId);
    }
    if (input.teamId) await this.findTeam(this.prisma, actor, input.teamId);

    return this.prisma.$transaction(async (tx) => {
      // Atomic increment, so concurrent tickets never share a number
      const { ticketSequence: number } = await tx.organization.update({
        where: { id: actor.organizationId },
        data: { ticketSequence: { increment: 1 } },
        select: { ticketSequence: true },
      });
      return tx.ticket.create({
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
    });
  }

  /** Newest first. UUIDv7 ids are time-ordered, so `id < cursor` pages backwards. */
  async list(actor: AuthUser, query: ListTicketsQuery) {
    const filters: Prisma.TicketWhereInput = {
      status: query.status && { in: query.status },
      priority: query.priority,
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
      where: { AND: [this.scope(actor), filters] },
      select: ticketListSelect,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const data = hasMore ? rows.slice(0, query.limit) : rows;
    return { data, nextCursor: hasMore ? data.at(-1)!.id : null };
  }

  /** Counts for the dashboard. */
  async summary(actor: AuthUser) {
    const scope = this.scope(actor);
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
    const ticket = await this.prisma.ticket.findFirst({
      where: { id, ...this.scope(actor) },
      select: ticketDetailSelect,
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  async update(actor: AuthUser, id: string, input: UpdateTicketInput) {
    if (actor.role === Role.CUSTOMER) {
      const onlyClosing =
        Object.keys(input).length === 1 &&
        input.status === TicketStatus.CLOSED;
      if (!onlyClosing) {
        throw new ForbiddenException('Customers can only close their tickets');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await this.lockTicket(tx, actor, id);
      const data: Prisma.TicketUncheckedUpdateInput = {};
      const events: NewEvent[] = [];

      if (input.subject !== undefined) data.subject = input.subject;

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

      if (
        input.assigneeId !== undefined &&
        input.assigneeId !== current.assigneeId
      ) {
        this.assertCanAssign(actor, current.assigneeId, input.assigneeId);
        const next = input.assigneeId
          ? await this.findAssignee(tx, actor, input.assigneeId)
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
          ? await this.findTeam(tx, actor, input.teamId)
          : null;
        data.teamId = input.teamId;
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
      return tx.ticket.findUniqueOrThrow({
        where: { id },
        select: ticketDetailSelect,
      });
    });
  }

  /** Staff see every ticket in their organization; customers only their own. */
  private scope(actor: AuthUser): Prisma.TicketWhereInput {
    return actor.role === Role.CUSTOMER
      ? { organizationId: actor.organizationId, customerId: actor.id }
      : { organizationId: actor.organizationId };
  }

  private searchFilter(search: string): Prisma.TicketWhereInput[] {
    const filters: Prisma.TicketWhereInput[] = [
      { subject: { contains: search, mode: 'insensitive' } },
    ];
    const number = /^#?(\d{1,9})$/.exec(search);
    if (number) filters.push({ number: Number(number[1]) });
    return filters;
  }

  /**
   * Locks the ticket row until the transaction ends, so two people changing
   * the same ticket at once are applied one after the other and every check
   * below sees the latest status.
   */
  private async lockTicket(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
  ) {
    await tx.$queryRaw`
      SELECT id FROM tickets
      WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid
      FOR UPDATE`;
    const ticket = await tx.ticket.findFirst({
      where: { id, ...this.scope(actor) },
      select: {
        status: true,
        priority: true,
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
    if (!pickingUp && !handingBack) {
      throw new ForbiddenException(
        'Agents can only take unassigned tickets or unassign themselves',
      );
    }
  }

  private async findAssignee(
    db: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
  ) {
    const user = await db.user.findFirst({
      where: {
        id,
        organizationId: actor.organizationId,
        isActive: true,
        role: { in: [...STAFF_ROLES] },
      },
      select: { firstName: true, lastName: true },
    });
    if (!user) {
      throw new BadRequestException(
        'Assignee must be an active staff member of your organization',
      );
    }
    return user;
  }

  private async findTeam(
    db: Prisma.TransactionClient,
    actor: AuthUser,
    id: string,
  ) {
    const team = await db.team.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: { name: true },
    });
    if (!team) throw new BadRequestException('Team not found');
    return team;
  }

  private async assertActiveCustomer(actor: AuthUser, id: string) {
    const customer = await this.prisma.user.findFirst({
      where: {
        id,
        organizationId: actor.organizationId,
        role: Role.CUSTOMER,
        isActive: true,
      },
      select: { id: true },
    });
    if (!customer) {
      throw new BadRequestException(
        'customerId must be an active customer in your organization',
      );
    }
  }
}
