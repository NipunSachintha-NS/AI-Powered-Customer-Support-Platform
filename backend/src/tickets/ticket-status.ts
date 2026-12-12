import { TicketStatus } from '../generated/prisma/client.js';

const { OPEN, IN_PROGRESS, WAITING_ON_CUSTOMER, RESOLVED, CLOSED } =
  TicketStatus;

/** Statuses that still need work from someone. */
export const ACTIVE_STATUSES: readonly TicketStatus[] = [
  OPEN,
  IN_PROGRESS,
  WAITING_ON_CUSTOMER,
];

/**
 * Allowed status moves. A resolved ticket can be reopened; a closed ticket can
 * only go back to OPEN (and only staff may do that, see TicketsService).
 */
const TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  [OPEN]: [IN_PROGRESS, WAITING_ON_CUSTOMER, RESOLVED, CLOSED],
  [IN_PROGRESS]: [OPEN, WAITING_ON_CUSTOMER, RESOLVED, CLOSED],
  [WAITING_ON_CUSTOMER]: [OPEN, IN_PROGRESS, RESOLVED, CLOSED],
  [RESOLVED]: [OPEN, IN_PROGRESS, CLOSED],
  [CLOSED]: [OPEN],
};

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * The lifecycle timestamps after moving to `to`. Resolving stamps resolvedAt,
 * closing stamps closedAt (and resolvedAt if it was never resolved), and any
 * move back to an active status clears both.
 */
export function statusTimestamps(
  to: TicketStatus,
  current: { resolvedAt: Date | null },
  now: Date,
): { resolvedAt: Date | null; closedAt: Date | null } {
  switch (to) {
    case RESOLVED:
      return { resolvedAt: now, closedAt: null };
    case CLOSED:
      return { resolvedAt: current.resolvedAt ?? now, closedAt: now };
    default:
      return { resolvedAt: null, closedAt: null };
  }
}
