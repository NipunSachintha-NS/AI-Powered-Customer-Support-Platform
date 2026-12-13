import { Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { STAFF_ROLES } from '../common/roles.js';
import { ReplySuggestionService } from './reply-suggestion.service.js';

const uuid = z.uuid();

@Controller('tickets/:ticketId')
@Roles(...STAFF_ROLES)
export class AssistantController {
  constructor(private readonly suggestions: ReplySuggestionService) {}

  /** Drafts a reply from the knowledge base. Each call costs tokens: 10/min per user. */
  @Post('reply-suggestion')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  suggestReply(
    @CurrentUser() user: AuthUser,
    @Param('ticketId', { schema: uuid }) ticketId: string,
  ) {
    return this.suggestions.suggest(user, ticketId);
  }
}
