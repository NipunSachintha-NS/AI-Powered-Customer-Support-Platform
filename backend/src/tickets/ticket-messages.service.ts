import {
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
import { TicketNotifier } from '../notifications/ticket-notifier.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lockTicketRow, ticketScope } from './ticket-access.js';
import { statusTimestamps } from './ticket-status.js';
import type {
  CreateMessageInput,
  ListMessagesQuery,
} from './tickets.schemas.js';
import { personSelect } from './tickets.service.js';

const messageSelect = {
  id: true,
  body: true,
  isInternal: true,
  createdAt: true,
  author: { select: personSelect },
} as const satisfies Prisma.TicketMessageSelect;

@Injectable()
export class TicketMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: TicketNotifier,
  ) {}

  /** Oldest first, like a chat. Customers never see internal notes. */
  async list(actor: AuthUser, ticketId: string, query: ListMessagesQuery) {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, ...ticketScope(actor) },
      select: { id: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    const rows = await this.prisma.ticketMessage.findMany({
      where: {
        ticketId,
        ...(actor.role === Role.CUSTOMER && { isInternal: false }),
        ...(query.cursor && { id: { gt: query.cursor } }),
      },
      select: messageSelect,
      orderBy: { id: 'asc' },
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const data = hasMore ? rows.slice(0, query.limit) : rows;
    return { data, nextCursor: hasMore ? data.at(-1)!.id : null };
  }

  async create(actor: AuthUser, ticketId: string, input: CreateMessageInput) {
    const isCustomer = actor.role === Role.CUSTOMER;
    if (isCustomer && input.isInternal) {
      throw new ForbiddenException('Customers cannot add internal notes');
    }

    const { message, info, notices } = await this.prisma.$transaction(
      async (tx) => {
        await lockTicketRow(tx, actor, ticketId);
        const ticket = await tx.ticket.findFirst({
          where: { id: ticketId, ...ticketScope(actor) },
          select: {
            number: true,
            subject: true,
            customerId: true,
            teamId: true,
            status: true,
            assigneeId: true,
            resolvedAt: true,
            firstResponseAt: true,
          },
        });
        if (!ticket) throw new NotFoundException('Ticket not found');

        // Staff can still leave internal notes on a closed ticket
        if (ticket.status === TicketStatus.CLOSED && !input.isInternal) {
          throw new ConflictException(
            isCustomer
              ? 'This ticket is closed. Please open a new ticket.'
              : 'Reopen the ticket before replying to the customer',
          );
        }

        const now = new Date();
        const message = await tx.ticketMessage.create({
          data: {
            ticketId,
            authorId: actor.id,
            body: input.body,
            isInternal: input.isInternal,
          },
          select: messageSelect,
        });

        const data: Prisma.TicketUncheckedUpdateInput = {};
        // updatedAt is visible to the customer, so an internal note leaves it
        if (!input.isInternal) data.updatedAt = now;

        if (!isCustomer && !input.isInternal && !ticket.firstResponseAt) {
          data.firstResponseAt = now;
        }

        // A customer reply hands the ticket back to the support team
        const waitingOnCustomer =
          ticket.status === TicketStatus.WAITING_ON_CUSTOMER ||
          ticket.status === TicketStatus.RESOLVED;
        if (isCustomer && waitingOnCustomer) {
          const next = ticket.assigneeId
            ? TicketStatus.IN_PROGRESS
            : TicketStatus.OPEN;
          data.status = next;
          Object.assign(data, statusTimestamps(next, ticket, now));
          await tx.ticketEvent.create({
            data: {
              ticketId,
              actorId: actor.id,
              type: TicketEventType.STATUS_CHANGED,
              fromValue: ticket.status,
              toValue: next,
            },
          });
        }

        if (Object.keys(data).length > 0) {
          await tx.ticket.update({ where: { id: ticketId }, data });
        }

        const info = {
          id: ticketId,
          number: ticket.number,
          subject: ticket.subject,
          organizationId: actor.organizationId,
          customerId: ticket.customerId,
          assigneeId: ticket.assigneeId,
          teamId: ticket.teamId,
        };
        const notices = await this.notifier.messageAdded(
          tx,
          actor,
          info,
          input,
        );
        return { message, info, notices };
      },
    );
    // Internal notes stay among staff, as does the hint that one was written
    this.notifier.publish(info, notices, !input.isInternal);
    return message;
  }
}
