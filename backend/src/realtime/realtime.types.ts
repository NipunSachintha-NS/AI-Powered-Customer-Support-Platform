import type { AuthUser } from '../auth/auth.types.js';
import type { NotificationDto } from '../notifications/notification.dto.js';

/** Events the server pushes. Clients send nothing: they only listen. */
export interface ServerToClientEvents {
  /** A new notification for this user */
  notification: (notification: NotificationDto) => void;
  /** Something about this ticket changed: refetch it if it's on screen */
  'ticket.changed': (payload: { ticketId: string }) => void;
  /** Many tickets changed at once: refetch the tickets on screen */
  'tickets.changed': () => void;
  /** Notifications were marked read (maybe in another tab): refresh the badge */
  'notifications.read': () => void;
}

export type ClientToServerEvents = Record<string, never>;
export type InterServerEvents = Record<string, never>;

export interface SocketData {
  user: AuthUser;
  /** When the access token the socket was opened with expires (ms) */
  expiresAt: number;
  expiryTimer?: NodeJS.Timeout;
}

/** Every socket of one user, on any server instance. */
export const userRoom = (userId: string) => `user:${userId}`;

/** Every staff member of one organization. */
export const staffRoom = (organizationId: string) =>
  `org:${organizationId}:staff`;
