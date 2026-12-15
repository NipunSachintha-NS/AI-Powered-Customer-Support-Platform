import { Injectable, Logger } from '@nestjs/common';
import type { NotificationDto } from '../notifications/notification.dto.js';
import { RealtimeGateway, type RealtimeServer } from './realtime.gateway.js';
import { staffRoom, userRoom } from './realtime.types.js';

export interface ChangedTicket {
  id: string;
  organizationId: string;
  customerId: string;
}

/**
 * Sends events to users, wherever they're connected. Called after the change
 * has committed. Events are hints: the database is the source of truth, so a
 * failure here is logged and never fails the request that caused it.
 */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);

  constructor(private readonly gateway: RealtimeGateway) {}

  notify(notifications: NotificationDto[]): void {
    this.emit((server) => {
      for (const notification of notifications) {
        server
          .to(userRoom(notification.userId))
          .emit('notification', notification);
      }
    });
  }

  /**
   * Staff all see the ticket in their lists. The customer is told only about
   * changes they can see: not internal notes, nor team or category changes.
   */
  ticketChanged(ticket: ChangedTicket, customerCanSee: boolean): void {
    this.emit((server) => {
      const rooms = [staffRoom(ticket.organizationId)];
      if (customerCanSee) rooms.push(userRoom(ticket.customerId));
      server.to(rooms).emit('ticket.changed', { ticketId: ticket.id });
    });
  }

  /**
   * One event for a bulk change (an agent's tickets released, a team
   * deleted). It carries no ids: there may be thousands, and clients only
   * need to refetch what they show. `customerIds` are the customers who can
   * see the change; leave them out when only staff can.
   */
  ticketsChanged(organizationId: string, customerIds: string[] = []): void {
    this.emit((server) =>
      server
        .to([
          staffRoom(organizationId),
          ...new Set(customerIds.map((id) => userRoom(id))),
        ])
        .emit('tickets.changed'),
    );
  }

  notificationsRead(userId: string): void {
    this.emit((server) =>
      server.to(userRoom(userId)).emit('notifications.read'),
    );
  }

  /**
   * Closes the user's sockets on every instance. Their client reconnects and
   * is checked again: a deactivated user is refused, a new role gets the
   * rooms that go with it.
   */
  disconnectUser(userId: string): void {
    this.emit((server) => server.in(userRoom(userId)).disconnectSockets(true));
  }

  private emit(send: (server: RealtimeServer) => void): void {
    const server = this.gateway.server;
    if (!server) return; // not initialized (e.g. a script using the app context)
    try {
      send(server);
    } catch (error) {
      this.logger.warn(`Could not send a realtime event: ${String(error)}`);
    }
  }
}
