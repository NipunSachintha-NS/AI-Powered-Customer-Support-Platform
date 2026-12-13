import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import {
  listAuditLogsQuerySchema,
  type ListAuditLogsQuery,
} from './audit.schemas.js';
import { AuditService } from './audit.service.js';

/** The audit log is for admins: it shows who signed in from where. */
@Controller('audit-logs')
@Roles(Role.ADMIN)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listAuditLogsQuerySchema }) query: ListAuditLogsQuery,
  ) {
    return this.audit.list(user, query);
  }
}
