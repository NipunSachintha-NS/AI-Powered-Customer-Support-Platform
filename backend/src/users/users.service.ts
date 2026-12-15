import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AuditAction,
  AuditTargetType,
  Prisma,
  Role,
  TicketEventType,
  TicketStatus,
} from '../generated/prisma/client.js';
import { AuditService, type AuditEntry } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PasswordService } from '../auth/password.service.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import type {
  ChangePasswordInput,
  CreateUserInput,
  ListUsersQuery,
  UpdateProfileInput,
  UpdateUserInput,
} from './users.schemas.js';

/** Fields returned by the API. Never includes the password hash. */
export const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  isActive: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;

/** Roles a MANAGER may create and manage. ADMIN manages everyone. */
const MANAGER_MANAGEABLE: readonly Role[] = [Role.AGENT, Role.CUSTOMER];

const userTarget = (user: { id: string; email: string }) => ({
  type: AuditTargetType.USER,
  id: user.id,
  label: user.email,
});

const fullName = (user: { firstName: string; lastName: string }) =>
  `${user.firstName} ${user.lastName}`;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Cursor pagination: UUIDv7 ids are time-ordered, so `id > cursor` is stable. */
  async list(actor: AuthUser, query: ListUsersQuery) {
    const where: Prisma.UserWhereInput = {
      organizationId: actor.organizationId,
      role: query.role,
      isActive: query.isActive,
      ...(query.search && {
        OR: [
          { email: { contains: query.search, mode: 'insensitive' } },
          { firstName: { contains: query.search, mode: 'insensitive' } },
          { lastName: { contains: query.search, mode: 'insensitive' } },
        ],
      }),
      ...(query.cursor && { id: { gt: query.cursor } }),
    };

    const rows = await this.prisma.user.findMany({
      where,
      select: userSelect,
      orderBy: { id: 'asc' },
      take: query.limit + 1, // one extra row tells us whether there is a next page
    });
    const hasMore = rows.length > query.limit;
    const data = hasMore ? rows.slice(0, query.limit) : rows;
    return { data, nextCursor: hasMore ? data.at(-1)!.id : null };
  }

  /** Users from another organization are simply "not found". */
  async findOne(actor: AuthUser, id: string): Promise<PublicUser> {
    const isStaff = actor.role === Role.ADMIN || actor.role === Role.MANAGER;
    if (!isStaff && actor.id !== id) {
      throw new ForbiddenException('You can only view your own profile');
    }
    const user = await this.prisma.user.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: userSelect,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async create(actor: AuthUser, input: CreateUserInput): Promise<PublicUser> {
    this.assertCanManageRole(actor, input.role);
    const passwordHash = await this.passwords.hash(input.password);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: input.email,
            firstName: input.firstName,
            lastName: input.lastName,
            role: input.role,
            passwordHash,
            organizationId: actor.organizationId,
          },
          select: userSelect,
        });
        await this.audit.record(tx, {
          organizationId: actor.organizationId,
          actor,
          action: AuditAction.USER_CREATED,
          target: userTarget(user),
          metadata: { role: user.role },
        });
        return user;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }
  }

  /**
   * Admin/manager update of another user. Runs under READ COMMITTED with row
   * locks, always taken in this order:
   * 1. The organization's active admins (FOR NO KEY UPDATE, by id), when the
   *    role or active flag changes. Two admins demoting each other are then
   *    applied one after the other, and the second sees no admin would be
   *    left. Not FOR UPDATE: that would also block foreign key checks on these
   *    rows (an admin writing a ticket event) and deadlock with ticket writes.
   * 2. The user itself (FOR NO KEY UPDATE), before reading it: the role
   *    checks and the audit entry's "from" values are then the ones this
   *    update replaces, not a concurrent edit's. Ticket and team writes that
   *    reference this user hold a FOR SHARE lock on it, so this waits for them
   *    and the statements below see their tickets and memberships. Writes
   *    that come later see the new role or active flag and are refused.
   * (A SERIALIZABLE snapshot would be taken too early to see those writes.)
   */
  async update(
    actor: AuthUser,
    id: string,
    input: UpdateUserInput,
  ): Promise<PublicUser> {
    if (actor.id === id && (input.role || input.isActive !== undefined)) {
      throw new BadRequestException(
        'You cannot change your own role or deactivate yourself',
      );
    }

    const changesAccess =
      input.role !== undefined || input.isActive !== undefined;

    const { user, released } = await this.prisma.$transaction(async (tx) => {
      if (changesAccess) {
        await tx.$queryRaw`
            SELECT id FROM users
            WHERE organization_id = ${actor.organizationId}::uuid
              AND role = 'ADMIN' AND is_active
            ORDER BY id
            FOR NO KEY UPDATE`;
      }

      const [target] = await tx.$queryRaw<
        { role: Role; isActive: boolean; firstName: string; lastName: string }[]
      >`
          SELECT role, is_active AS "isActive",
                 first_name AS "firstName", last_name AS "lastName"
          FROM users
          WHERE id = ${id}::uuid
            AND organization_id = ${actor.organizationId}::uuid
          FOR NO KEY UPDATE`;
      if (!target) throw new NotFoundException('User not found');

      this.assertCanManageRole(actor, target.role);
      if (input.role) this.assertCanManageRole(actor, input.role);

      const updated = await tx.user.update({
        where: { id },
        data: input,
        select: userSelect,
      });

      const activeAdmins = changesAccess
        ? await tx.user.count({
            where: {
              organizationId: actor.organizationId,
              role: Role.ADMIN,
              isActive: true,
            },
          })
        : 1;
      if (activeAdmins === 0) {
        throw new ConflictException(
          'The organization must keep at least one active admin',
        );
      }

      // Customers can't be in teams, so a demotion leaves them all
      if (input.role === Role.CUSTOMER) {
        await tx.teamMember.deleteMany({ where: { userId: id } });
      }

      // A deactivated user is signed out everywhere immediately
      if (input.isActive === false) {
        await this.tokens.revokeAllForUser(id, tx);
      }

      // Someone who can no longer work tickets hands theirs back
      const released =
        input.isActive === false || input.role === Role.CUSTOMER
          ? await this.releaseTickets(tx, actor, updated)
          : [];

      // A demoted user's notifications go too: they may quote internal
      // notes. After the release, which waits for ticket writes in progress,
      // so this also sees the notifications those just committed.
      if (input.role === Role.CUSTOMER) {
        await tx.notification.deleteMany({ where: { userId: id } });
      }

      await this.audit.record(
        tx,
        ...this.describeUpdate(actor, target, updated, released.length),
      );
      return { user: updated, released };
    });

    // Open sockets were authorized for the old role or an active account:
    // close them, and the client reconnects under the new rules (or can't)
    if (changesAccess) this.realtime.disconnectUser(id);
    // The released tickets are unassigned in everyone's lists now. Customers
    // see who handles their ticket, so theirs are told too.
    if (released.length > 0) {
      this.realtime.ticketsChanged(
        actor.organizationId,
        released.map((ticket) => ticket.customerId),
      );
    }
    return user;
  }

  /** One audit entry per kind of change, so each can be filtered on. */
  private describeUpdate(
    actor: AuthUser,
    before: Pick<PublicUser, 'role' | 'isActive' | 'firstName' | 'lastName'>,
    after: PublicUser,
    ticketsReleased: number,
  ): AuditEntry[] {
    const entry = (
      action: AuditAction,
      metadata?: Prisma.InputJsonObject,
    ): AuditEntry => ({
      organizationId: actor.organizationId,
      actor,
      action,
      target: userTarget(after),
      metadata,
    });
    const entries: AuditEntry[] = [];
    if (fullName(before) !== fullName(after)) {
      entries.push(
        entry(AuditAction.USER_UPDATED, {
          from: fullName(before),
          to: fullName(after),
        }),
      );
    }
    if (before.role !== after.role) {
      entries.push(
        entry(AuditAction.USER_ROLE_CHANGED, {
          from: before.role,
          to: after.role,
          ...(ticketsReleased > 0 && { ticketsReleased }),
        }),
      );
    }
    if (before.isActive !== after.isActive) {
      entries.push(
        after.isActive
          ? entry(AuditAction.USER_REACTIVATED)
          : entry(AuditAction.USER_DEACTIVATED, { ticketsReleased }),
      );
    }
    return entries;
  }

  updateProfile(
    actor: AuthUser,
    input: UpdateProfileInput,
  ): Promise<PublicUser> {
    return this.prisma.user.update({
      where: { id: actor.id },
      data: input,
      select: userSelect,
    });
  }

  /** Changing the password signs out every session, including this one. */
  async changePassword(
    actor: AuthUser,
    input: ChangePasswordInput,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      select: { passwordHash: true },
    });
    const valid = await this.passwords.verify(
      user.passwordHash,
      input.currentPassword,
    );
    if (!valid) throw new UnauthorizedException('Current password is wrong');

    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: actor.id },
        data: { passwordHash },
      });
      await this.tokens.revokeAllForUser(actor.id, tx);
      await this.audit.record(tx, {
        organizationId: actor.organizationId,
        actor,
        action: AuditAction.PASSWORD_CHANGED,
        target: userTarget(actor),
      });
    });
  }

  /**
   * Unassigns every unfinished ticket (anything not CLOSED) from `user`, so
   * the tickets return to the unassigned queue instead of waiting on someone
   * who can't sign in or isn't staff any more. Closed tickets keep their
   * assignee as history.
   *
   * One UPDATE ... RETURNING: a ticket someone is reassigning right now is
   * re-checked after their change, and skipped if it's no longer this user's.
   */
  private async releaseTickets(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    user: PublicUser,
  ): Promise<{ id: string; customerId: string }[]> {
    const tickets = await tx.ticket.updateManyAndReturn({
      where: { assigneeId: user.id, status: { not: TicketStatus.CLOSED } },
      data: { assigneeId: null },
      select: { id: true, customerId: true },
    });
    if (tickets.length === 0) return [];

    await tx.ticketEvent.createMany({
      data: tickets.map(({ id: ticketId }) => ({
        ticketId,
        actorId: actor.id,
        type: TicketEventType.ASSIGNEE_CHANGED,
        fromValue: fullName(user),
        toValue: null,
      })),
    });
    return tickets;
  }

  private assertCanManageRole(actor: AuthUser, role: Role): void {
    if (actor.role === Role.ADMIN) return;
    if (actor.role === Role.MANAGER && MANAGER_MANAGEABLE.includes(role)) {
      return;
    }
    throw new ForbiddenException(`You cannot manage users with role ${role}`);
  }
}
