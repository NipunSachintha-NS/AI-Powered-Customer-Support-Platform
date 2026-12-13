import { Controller, Get, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import {
  knowledgeSearchQuerySchema,
  type KnowledgeSearchQuery,
} from './knowledge-search.schemas.js';
import { KnowledgeSearchService } from './knowledge-search.service.js';

/** Open to everyone signed in: only published articles are ever indexed. */
@Controller('knowledge')
export class KnowledgeSearchController {
  constructor(private readonly search: KnowledgeSearchService) {}

  @Get('search')
  searchArticles(
    @CurrentUser() user: AuthUser,
    @Query({ schema: knowledgeSearchQuerySchema }) query: KnowledgeSearchQuery,
  ) {
    return this.search.searchArticles(
      user.organizationId,
      query.q,
      query.limit,
      { keywords: query.match },
    );
  }
}
