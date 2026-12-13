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
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { MANAGER_ROLES, STAFF_ROLES } from '../common/roles.js';
import {
  createArticleSchema,
  listArticlesQuerySchema,
  updateArticleSchema,
  type CreateArticleInput,
  type ListArticlesQuery,
  type UpdateArticleInput,
} from './articles.schemas.js';
import { ArticlesService } from './articles.service.js';

const uuid = z.uuid();

/** Everyone signed in reads (customers: published only); staff write. */
@Controller('articles')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listArticlesQuerySchema }) query: ListArticlesQuery,
  ) {
    return this.articles.list(user, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
  ) {
    return this.articles.findOne(user, id);
  }

  @Post()
  @Roles(...STAFF_ROLES)
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createArticleSchema }) body: CreateArticleInput,
  ) {
    return this.articles.create(user, body);
  }

  @Patch(':id')
  @Roles(...STAFF_ROLES)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
    @Body({ schema: updateArticleSchema }) body: UpdateArticleInput,
  ) {
    return this.articles.update(user, id, body);
  }

  @Delete(':id')
  @Roles(...MANAGER_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
  ): Promise<void> {
    return this.articles.remove(user, id);
  }
}
