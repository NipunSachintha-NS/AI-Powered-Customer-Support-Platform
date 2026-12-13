import { Controller, Get, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { MANAGER_ROLES } from '../common/roles.js';
import {
  overviewQuerySchema,
  type OverviewQuery,
} from './analytics.schemas.js';
import { AnalyticsService } from './analytics.service.js';

/** Team performance, for the people who run the team. */
@Controller('analytics')
@Roles(...MANAGER_ROLES)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  overview(
    @CurrentUser() user: AuthUser,
    @Query({ schema: overviewQuerySchema }) query: OverviewQuery,
  ) {
    return this.analytics.overview(user, query);
  }
}
