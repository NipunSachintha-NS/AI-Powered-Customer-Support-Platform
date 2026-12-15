import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditAction,
  AuditTargetType,
  Prisma,
  type Role,
  TicketEventType,
} from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { isPrismaError, PrismaCode } from '../common/prisma-errors.js';
import { isStaff } from '../common/roles.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import type { CreateTeamInput, UpdateTeamInput } from './teams.schemas.js';

const teamSelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { members: true } },
} as const satisfies Prisma.TeamSelect;

const memberUserSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  isActive: true,
} as const satisfies Prisma.UserSelect;

type TeamRow = Prisma.TeamGetPayload<{ select: typeof teamSelect }>;

const teamTarget = (team: { id: string; name: string }) => ({
  type: AuditTargetType.TEAM,
  id: team.id,
  label: team.name,
});

/** How a member appears in the audit entry for joining or leaving a team. */
const memberDetails = (user: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}) => ({
  member: {
    id: user.id,
    name: `${user.firstName} ${user.lastName}`,
    email: user.email,
  },
});

/** `_count.members` becomes a flat `memberCount` in API responses. */
const toTeam = ({ _count, ...team }: TeamRow) => ({
  ...team,
  memberCount: _count.members,
});

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Organizations have a handful of teams, so this list isn't paginated. */
  async list(actor: AuthUser) {
    const teams = await this.prisma.team.findMany({
      where: { organizationId: actor.organizationId },
      select: teamSelect,
      orderBy: { name: 'asc' },
    });
    return teams.map(toTeam);
  }

  async findOne(actor: AuthUser, id: string) {
    const team = await this.prisma.team.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: {
        ...teamSelect,
        members: {
          select: { joinedAt: true, user: { select: memberUserSelect } },
          orderBy: { joinedAt: 'asc' },
        },
      },
    });
    if (!team) throw new NotFoundException('Team not found');

    const { members, ...rest } = team;
    return {
      ...toTeam(rest),
      members: members.map(({ user, joinedAt }) => ({ ...user, joinedAt })),
    };
  }

  async create(actor: AuthUser, input: CreateTeamInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const team = await tx.team.create({
          data: { ...input, organizationId: actor.organizationId },
          select: teamSelect,
        });
        await this.audit.record(tx, {
          organizationId: actor.organizationId,
          actor,
          action: AuditAction.TEAM_CREATED,
          target: teamTarget(team),
        });
        return toTeam(team);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /** The row is locked first, so the audit entry's "from" values are the ones replaced. */
  async update(actor: AuthUser, id: string, input: UpdateTeamInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const [before] = await tx.$queryRaw<
          { name: string; description: string | null }[]
        >`
          SELECT name, description FROM teams
          WHERE id = ${id}::uuid
            AND organization_id = ${actor.organizationId}::uuid
          FOR NO KEY UPDATE`;
        if (!before) throw new NotFoundException('Team not found');

        const team = await tx.team.update({
          where: { id },
          data: input,
          select: teamSelect,
        });
        const changes: Record<
          string,
          { from: string | null; to: string | null }
        > = {};
        if (team.name !== before.name) {
          changes['name'] = { from: before.name, to: team.name };
        }
        if (team.description !== before.description) {
          changes['description'] = {
            from: before.description,
            to: team.description,
          };
        }
        if (Object.keys(changes).length > 0) {
          await this.audit.record(tx, {
            organizationId: actor.organizationId,
            actor,
            action: AuditAction.TEAM_UPDATED,
            target: teamTarget(team),
            metadata: changes,
          });
        }
        return toTeam(team);
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /**
   * Takes the team off its tickets, with a TEAM_CHANGED event on each so their
   * history says where it went, then deletes it. The team row is locked first:
   * a ticket being moved into the team right now finishes before we look, and
   * later ones find the team gone.
   */
  async remove(actor: AuthUser, id: string): Promise<void> {
    const unrouted = await this.prisma.$transaction(async (tx) => {
      const [team] = await tx.$queryRaw<{ name: string }[]>`
        SELECT name FROM teams
        WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid
        FOR UPDATE`;
      if (!team) throw new NotFoundException('Team not found');

      const tickets = await tx.ticket.updateManyAndReturn({
        where: { teamId: id },
        data: { teamId: null },
        select: { id: true },
      });
      if (tickets.length > 0) {
        await tx.ticketEvent.createMany({
          data: tickets.map(({ id: ticketId }) => ({
            ticketId,
            actorId: actor.id,
            type: TicketEventType.TEAM_CHANGED,
            fromValue: team.name,
            toValue: null,
          })),
        });
      }
      await tx.team.delete({ where: { id } });
      await this.audit.record(tx, {
        organizationId: actor.organizationId,
        actor,
        action: AuditAction.TEAM_DELETED,
        target: teamTarget({ id, name: team.name }),
        metadata: { ticketsUnrouted: tickets.length },
      });
      return tickets.length;
    });
    // Staff only: customers don't see which team has their ticket
    if (unrouted > 0) this.realtime.ticketsChanged(actor.organizationId);
  }

  /**
   * Idempotent: adding someone who is already a member does nothing.
   * The team and user rows are share-locked until the membership is written,
   * so the team can't be deleted, nor the user demoted to customer or
   * deactivated, between the checks and the insert.
   */
  async addMember(actor: AuthUser, teamId: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const [team] = await tx.$queryRaw<{ id: string; name: string }[]>`
        SELECT id, name FROM teams
        WHERE id = ${teamId}::uuid
          AND organization_id = ${actor.organizationId}::uuid
        FOR SHARE`;
      if (!team) throw new NotFoundException('Team not found');

      const [user] = await tx.$queryRaw<
        {
          id: string;
          email: string;
          firstName: string;
          lastName: string;
          role: Role;
          isActive: boolean;
        }[]
      >`
        SELECT id, email, first_name AS "firstName", last_name AS "lastName",
               role, is_active AS "isActive"
        FROM users
        WHERE id = ${userId}::uuid
          AND organization_id = ${actor.organizationId}::uuid
        FOR SHARE`;
      if (!user) throw new NotFoundException('User not found');
      if (!isStaff(user.role)) {
        throw new BadRequestException('Customers cannot join a team');
      }
      if (!user.isActive) {
        throw new BadRequestException('Inactive users cannot join a team');
      }

      const { count } = await tx.teamMember.createMany({
        data: [{ teamId, userId }],
        skipDuplicates: true,
      });
      if (count > 0) {
        await this.audit.record(tx, {
          organizationId: actor.organizationId,
          actor,
          action: AuditAction.TEAM_MEMBER_ADDED,
          target: teamTarget(team),
          metadata: memberDetails(user),
        });
      }
    });
  }

  async removeMember(
    actor: AuthUser,
    teamId: string,
    userId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const membership = await tx.teamMember.findFirst({
        where: {
          teamId,
          userId,
          team: { organizationId: actor.organizationId },
        },
        select: {
          team: { select: { id: true, name: true } },
          user: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
        },
      });
      // A concurrent removal makes the delete below fail with P2025: also a 404
      if (!membership) {
        throw new NotFoundException('User is not a member of this team');
      }
      await tx.teamMember.delete({
        where: { teamId_userId: { teamId, userId } },
      });
      await this.audit.record(tx, {
        organizationId: actor.organizationId,
        actor,
        action: AuditAction.TEAM_MEMBER_REMOVED,
        target: teamTarget(membership.team),
        metadata: memberDetails(membership.user),
      });
    });
  }

  private mapError(error: unknown): unknown {
    if (isPrismaError(error, PrismaCode.UniqueViolation)) {
      return new ConflictException('A team with this name already exists');
    }
    if (isPrismaError(error, PrismaCode.RecordNotFound)) {
      return new NotFoundException('Team not found');
    }
    return error;
  }
}
