import { Injectable } from '@nestjs/common';
import {
  type AuditAction,
  type AuditTargetType,
  Prisma,
} from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { currentRequest } from '../common/request-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListAuditLogsQuery } from './audit.schemas.js';

/** Who did it: a signed-in user, or null for the system and failed sign-ins. */
export type AuditActor = Pick<
  AuthUser,
  'id' | 'firstName' | 'lastName' | 'email'
> | null;

export interface AuditEntry {
  organizationId: string;
  actor: AuditActor;
  action: AuditAction;
  target?: { type: AuditTargetType; id: string; label: string };
  metadata?: Prisma.InputJsonObject;
}

/** Anything that can write: the Prisma client or a transaction. */
type Db = Pick<Prisma.TransactionClient, 'auditLog'>;

const auditLogSelect = {
  id: true,
  action: true,
  actorId: true,
  actorName: true,
  actorEmail: true,
  targetType: true,
  targetId: true,
  targetLabel: true,
  metadata: true,
  ipAddress: true,
  userAgent: true,
  createdAt: true,
} as const satisfies Prisma.AuditLogSelect;

type AuditLogRow = Prisma.AuditLogGetPayload<{ select: typeof auditLogSelect }>;

const present = ({
  actorId,
  actorName,
  actorEmail,
  targetType,
  targetId,
  targetLabel,
  ...entry
}: AuditLogRow) => ({
  ...entry,
  actor: actorId ? { id: actorId, name: actorName, email: actorEmail } : null,
  target:
    targetType && targetId
      ? { type: targetType, id: targetId, label: targetLabel }
      : null,
});

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes entries with `db`. Pass the transaction that makes the change, so
   * the entries commit or roll back with it. The client's IP and user agent
   * come from the current request, if any.
   */
  async record(db: Db, ...entries: AuditEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const { ipAddress, userAgent } = currentRequest();
    await db.auditLog.createMany({
      data: entries.map(({ actor, target, ...entry }) => ({
        ...entry,
        actorId: actor?.id,
        actorName: actor && `${actor.firstName} ${actor.lastName}`,
        actorEmail: actor?.email,
        targetType: target?.type,
        targetId: target?.id,
        targetLabel: target?.label,
        ipAddress,
        userAgent,
      })),
    });
  }

  /** Newest first. UUIDv7 ids are time-ordered, so `id < cursor` pages backwards. */
  async list(actor: AuthUser, query: ListAuditLogsQuery) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        organizationId: actor.organizationId,
        action: query.action,
        actorId: query.actorId,
        targetId: query.targetId,
        createdAt: {
          ...(query.from && { gte: new Date(query.from) }),
          ...(query.to && { lte: new Date(query.to) }),
        },
        ...(query.cursor && { id: { lt: query.cursor } }),
      },
      select: auditLogSelect,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      data: page.map(present),
      nextCursor: hasMore ? page.at(-1)!.id : null,
    };
  }
}
