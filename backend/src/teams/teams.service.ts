import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type Role,
  TicketEventType,
} from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { isPrismaError, PrismaCode } from '../common/prisma-errors.js';
import { isStaff } from '../common/roles.js';
import { PrismaService } from '../prisma/prisma.service.js';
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

/** `_count.members` becomes a flat `memberCount` in API responses. */
const toTeam = ({ _count, ...team }: TeamRow) => ({
  ...team,
  memberCount: _count.members,
});

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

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
      const team = await this.prisma.team.create({
        data: { ...input, organizationId: actor.organizationId },
        select: teamSelect,
      });
      return toTeam(team);
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async update(actor: AuthUser, id: string, input: UpdateTeamInput) {
    try {
      const team = await this.prisma.team.update({
        where: { id, organizationId: actor.organizationId },
        data: input,
        select: teamSelect,
      });
      return toTeam(team);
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
    await this.prisma.$transaction(async (tx) => {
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
    });
  }

  /**
   * Idempotent: adding someone who is already a member does nothing.
   * The team and user rows are share-locked until the membership is written,
   * so the team can't be deleted, nor the user demoted to customer or
   * deactivated, between the checks and the insert.
   */
  async addMember(actor: AuthUser, teamId: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const [team] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM teams
        WHERE id = ${teamId}::uuid
          AND organization_id = ${actor.organizationId}::uuid
        FOR SHARE`;
      if (!team) throw new NotFoundException('Team not found');

      const [user] = await tx.$queryRaw<{ role: Role; isActive: boolean }[]>`
        SELECT role, is_active AS "isActive" FROM users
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

      await tx.teamMember.createMany({
        data: [{ teamId, userId }],
        skipDuplicates: true,
      });
    });
  }

  async removeMember(
    actor: AuthUser,
    teamId: string,
    userId: string,
  ): Promise<void> {
    const { count } = await this.prisma.teamMember.deleteMany({
      where: { teamId, userId, team: { organizationId: actor.organizationId } },
    });
    if (count === 0) {
      throw new NotFoundException('User is not a member of this team');
    }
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
