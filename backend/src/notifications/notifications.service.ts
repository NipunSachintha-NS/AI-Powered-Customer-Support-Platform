import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { ticketScope } from '../tickets/ticket-access.js';
import { notificationSelect, toDto } from './notification.dto.js';
import type {
  ListNotificationsQuery,
  MarkReadInput,
} from './notifications.schemas.js';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * Only notifications about tickets the user can still open: someone who
   * lost access (a role change) doesn't keep seeing them.
   */
  private mine(actor: AuthUser): Prisma.NotificationWhereInput {
    return { userId: actor.id, ticket: ticketScope(actor) };
  }

  /** Newest first. UUIDv7 ids are time-ordered, so `id < cursor` pages backwards. */
  async list(actor: AuthUser, query: ListNotificationsQuery) {
    const rows = await this.prisma.notification.findMany({
      where: {
        ...this.mine(actor),
        ...(query.unread !== undefined && {
          readAt: query.unread ? null : { not: null },
        }),
        ...(query.cursor && { id: { lt: query.cursor } }),
      },
      select: notificationSelect,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      data: page.map(toDto),
      nextCursor: hasMore ? page.at(-1)!.id : null,
    };
  }

  async unreadCount(actor: AuthUser): Promise<{ count: number }> {
    const count = await this.prisma.notification.count({
      where: { ...this.mine(actor), readAt: null },
    });
    return { count };
  }

  /** Idempotent: already-read ones are left alone. Other tabs are told. */
  async markRead(
    actor: AuthUser,
    input: MarkReadInput,
  ): Promise<{ count: number }> {
    const { count } = await this.prisma.notification.updateMany({
      where: {
        userId: actor.id,
        readAt: null,
        ...(input.ids && { id: { in: input.ids } }),
        ...(input.ticketId && { ticketId: input.ticketId }),
      },
      data: { readAt: new Date() },
    });
    if (count > 0) this.realtime.notificationsRead(actor.id);
    return { count };
  }
}
