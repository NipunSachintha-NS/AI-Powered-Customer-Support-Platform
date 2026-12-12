import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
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

  async remove(actor: AuthUser, id: string): Promise<void> {
    try {
      await this.prisma.team.delete({
        where: { id, organizationId: actor.organizationId },
      });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /** Idempotent: adding someone who is already a member does nothing. */
  async addMember(actor: AuthUser, teamId: string, userId: string) {
    const [team, user] = await Promise.all([
      this.prisma.team.findFirst({
        where: { id: teamId, organizationId: actor.organizationId },
        select: { id: true },
      }),
      this.prisma.user.findFirst({
        where: { id: userId, organizationId: actor.organizationId },
        select: { role: true, isActive: true },
      }),
    ]);
    if (!team) throw new NotFoundException('Team not found');
    if (!user) throw new NotFoundException('User not found');
    if (!isStaff(user.role)) {
      throw new BadRequestException('Customers cannot join a team');
    }
    if (!user.isActive) {
      throw new BadRequestException('Inactive users cannot join a team');
    }

    try {
      await this.prisma.teamMember.createMany({
        data: [{ teamId, userId }],
        skipDuplicates: true,
      });
    } catch (error) {
      // The team was deleted between the check and the insert
      if (isPrismaError(error, PrismaCode.ForeignKeyViolation)) {
        throw new NotFoundException('Team not found');
      }
      throw error;
    }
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
