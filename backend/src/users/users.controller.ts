import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Role } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import {
  changePasswordSchema,
  createUserSchema,
  listUsersQuerySchema,
  updateProfileSchema,
  updateUserSchema,
  userIdSchema,
  type ChangePasswordInput,
  type CreateUserInput,
  type ListUsersQuery,
  type UpdateProfileInput,
  type UpdateUserInput,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  // "/me" routes are declared before "/:id" so they aren't captured by it

  @Patch('me')
  updateProfile(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateProfileSchema }) body: UpdateProfileInput,
  ) {
    return this.users.updateProfile(user, body);
  }

  @Post('me/password')
  @HttpCode(HttpStatus.NO_CONTENT)
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body({ schema: changePasswordSchema }) body: ChangePasswordInput,
  ): Promise<void> {
    return this.users.changePassword(user, body);
  }

  @Get()
  @Roles(Role.ADMIN, Role.MANAGER)
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listUsersQuerySchema }) query: ListUsersQuery,
  ) {
    return this.users.list(user, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
  ) {
    return this.users.findOne(user, id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.MANAGER)
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createUserSchema }) body: CreateUserInput,
  ) {
    return this.users.create(user, body);
  }

  @Patch(':id')
  @Roles(Role.ADMIN, Role.MANAGER)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: updateUserSchema }) body: UpdateUserInput,
  ) {
    return this.users.update(user, id, body);
  }
}
