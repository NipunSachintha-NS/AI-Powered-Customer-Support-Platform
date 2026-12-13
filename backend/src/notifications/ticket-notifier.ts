import { Injectable } from '@nestjs/common';
import {
  NotificationType,
  type Prisma,
  Role,
  TicketStatus,
} from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import {
  type NotificationData,
  type NotificationDto,
  notificationSelect,
  toDto,
} from './notification.dto.js';

/** The ticket as it is after the change. */
export interface TicketInfo {
  id: string;
  number: number;
  subject: string;
  organizationId: string;
  customerId: string;
  assigneeId: string | null;
  teamId: string | null;
}

/** Who caused it: a user, or null for AI triage. */
type Actor = Pick<AuthUser, 'id' | 'firstName' | 'lastName' | 'role'> | null;

const EXCERPT_LENGTH = 140;

export function excerptOf(body: string): string {
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length > EXCERPT_LENGTH
    ? `${text.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…`
    : text;
}

/**
 * Decides who hears about a ticket change, and writes their notifications in
 * the caller's transaction, so they exist exactly when the change does.
 * Nobody is notified of their own actions. After commit, the caller hands
 * the result to publish(), which pushes it over the WebSocket.
 */
@Injectable()
export class TicketNotifier {
  constructor(private readonly realtime: RealtimeService) {}

  /** The new assignee, unless they took it themselves. */
  assigned(
    tx: Prisma.TransactionClient,
    actor: Actor,
    ticket: TicketInfo,
  ): Promise<NotificationDto[]> {
    const to = ticket.assigneeId ? [ticket.assigneeId] : [];
    return this.write(tx, actor, ticket, NotificationType.TICKET_ASSIGNED, to);
  }

  /** The team's active members, while nobody is assigned to handle it. */
  async routed(
    tx: Prisma.TransactionClient,
    actor: Actor,
    ticket: TicketInfo,
    teamName: string,
  ): Promise<NotificationDto[]> {
    if (!ticket.teamId || ticket.assigneeId) return [];
    const to = await this.teamMembers(tx, ticket.teamId);
    return this.write(tx, actor, ticket, NotificationType.TICKET_ROUTED, to, {
      teamName,
    });
  }

  /**
   * A customer reply goes to whoever is responsible: the assignee, or else
   * the team. A staff reply goes to the customer, and to the assignee when a
   * colleague answered. An internal note goes to the assignee only.
   */
  async messageAdded(
    tx: Prisma.TransactionClient,
    actor: NonNullable<Actor>,
    ticket: TicketInfo,
    message: { body: string; isInternal: boolean },
  ): Promise<NotificationDto[]> {
    const extra = { excerpt: excerptOf(message.body) };
    const assignee = ticket.assigneeId ? [ticket.assigneeId] : [];
    if (message.isInternal) {
      return this.write(
        tx,
        actor,
        ticket,
        NotificationType.TICKET_NOTE,
        assignee,
        extra,
      );
    }
    let to: string[];
    if (actor.role === Role.CUSTOMER) {
      to =
        assignee.length > 0 || !ticket.teamId
          ? assignee
          : await this.teamMembers(tx, ticket.teamId);
    } else {
      to = [ticket.customerId, ...assignee];
    }
    return this.write(
      tx,
      actor,
      ticket,
      NotificationType.TICKET_REPLY,
      to,
      extra,
    );
  }

  /**
   * Resolved or closed: the customer hears it from staff, and the assignee
   * hears it when the customer closes their own ticket.
   */
  statusChanged(
    tx: Prisma.TransactionClient,
    actor: NonNullable<Actor>,
    ticket: TicketInfo,
    status: TicketStatus,
  ): Promise<NotificationDto[]> {
    if (status !== TicketStatus.RESOLVED && status !== TicketStatus.CLOSED) {
      return Promise.resolve([]);
    }
    const to =
      actor.role === Role.CUSTOMER
        ? ticket.assigneeId
          ? [ticket.assigneeId]
          : []
        : [ticket.customerId];
    return this.write(
      tx,
      actor,
      ticket,
      NotificationType.TICKET_STATUS_CHANGED,
      to,
      { status },
    );
  }

  /** After commit: push the notifications, and tell open screens to refresh. */
  publish(
    ticket: TicketInfo,
    notifications: NotificationDto[],
    customerCanSee: boolean,
  ): void {
    this.realtime.notify(notifications);
    this.realtime.ticketChanged(ticket, customerCanSee);
  }

  private async write(
    tx: Prisma.TransactionClient,
    actor: Actor,
    ticket: TicketInfo,
    type: NotificationType,
    recipients: string[],
    extra: Partial<NotificationData> = {},
  ): Promise<NotificationDto[]> {
    const userIds = [...new Set(recipients)].filter((id) => id !== actor?.id);
    if (userIds.length === 0) return [];

    const data: NotificationData = {
      ticketNumber: ticket.number,
      subject: ticket.subject,
      actorName: actor ? `${actor.firstName} ${actor.lastName}` : null,
      ...extra,
    };
    const rows = await tx.notification.createManyAndReturn({
      data: userIds.map((userId) => ({
        userId,
        type,
        ticketId: ticket.id,
        actorId: actor?.id ?? null,
        data: data as unknown as Prisma.InputJsonObject,
      })),
      select: notificationSelect,
    });
    return rows.map(toDto);
  }

  private async teamMembers(
    tx: Prisma.TransactionClient,
    teamId: string,
  ): Promise<string[]> {
    const members = await tx.teamMember.findMany({
      where: { teamId, user: { isActive: true } },
      select: { userId: true },
    });
    return members.map((m) => m.userId);
  }
}
