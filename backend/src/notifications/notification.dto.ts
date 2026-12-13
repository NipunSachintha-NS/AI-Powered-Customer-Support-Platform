import type {
  NotificationType,
  Prisma,
  TicketStatus,
} from '../generated/prisma/client.js';

/** What a notification shows, as it was when it was sent. */
export interface NotificationData {
  ticketNumber: number;
  subject: string;
  /** Who did it; null for AI triage */
  actorName: string | null;
  /** The start of a reply or note */
  excerpt?: string;
  /** TICKET_STATUS_CHANGED: the new status */
  status?: TicketStatus;
  /** TICKET_ROUTED: the team it was routed to */
  teamName?: string;
}

export const notificationSelect = {
  id: true,
  userId: true,
  type: true,
  ticketId: true,
  data: true,
  readAt: true,
  createdAt: true,
} as const satisfies Prisma.NotificationSelect;

type NotificationRow = Prisma.NotificationGetPayload<{
  select: typeof notificationSelect;
}>;

export type NotificationDto = Omit<NotificationRow, 'data'> & {
  type: NotificationType;
  data: NotificationData;
};

/** `data` is JSON in the database; only TicketNotifier writes it. */
export const toDto = (row: NotificationRow): NotificationDto => ({
  ...row,
  data: row.data as unknown as NotificationData,
});
