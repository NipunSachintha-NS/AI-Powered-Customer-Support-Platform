import { Prisma, Role } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';

/** Staff see every ticket in their organization; customers only their own. */
export function ticketScope(actor: AuthUser): Prisma.TicketWhereInput {
  return actor.role === Role.CUSTOMER
    ? { organizationId: actor.organizationId, customerId: actor.id }
    : { organizationId: actor.organizationId };
}

/**
 * Locks the ticket row (SELECT ... FOR NO KEY UPDATE) until the transaction ends.
 * Two people changing the same ticket at once are then applied one after the
 * other, so checks made after the lock always see the latest status.
 * NO KEY UPDATE is enough: it doesn't block other transactions that only
 * reference the ticket (inserting messages or events checks the foreign key).
 * The caller still loads the ticket with ticketScope() to enforce access.
 */
export async function lockTicketRow(
  tx: Prisma.TransactionClient,
  actor: AuthUser,
  id: string,
): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM tickets
    WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid
    FOR NO KEY UPDATE`;
}
