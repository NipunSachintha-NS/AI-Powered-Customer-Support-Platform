import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { MANAGER_ROLES, STAFF_ROLES } from '../common/roles.js';
import {
  createTeamSchema,
  updateTeamSchema,
  type CreateTeamInput,
  type UpdateTeamInput,
} from './teams.schemas.js';
import { TeamsService } from './teams.service.js';

const uuid = z.uuid();

/** Any staff member can see teams (to route tickets); managers change them. */
@Controller('teams')
@Roles(...STAFF_ROLES)
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.teams.list(user);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
  ) {
    return this.teams.findOne(user, id);
  }

  @Post()
  @Roles(...MANAGER_ROLES)
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createTeamSchema }) body: CreateTeamInput,
  ) {
    return this.teams.create(user, body);
  }

  @Patch(':id')
  @Roles(...MANAGER_ROLES)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
    @Body({ schema: updateTeamSchema }) body: UpdateTeamInput,
  ) {
    return this.teams.update(user, id, body);
  }

  @Delete(':id')
  @Roles(...MANAGER_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
  ): Promise<void> {
    return this.teams.remove(user, id);
  }

  @Put(':id/members/:userId')
  @Roles(...MANAGER_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  addMember(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
    @Param('userId', { schema: uuid }) userId: string,
  ): Promise<void> {
    return this.teams.addMember(user, id, userId);
  }

  @Delete(':id/members/:userId')
  @Roles(...MANAGER_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMember(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
    @Param('userId', { schema: uuid }) userId: string,
  ): Promise<void> {
    return this.teams.removeMember(user, id, userId);
  }
}
