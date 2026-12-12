import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { TicketMessagesService } from './ticket-messages.service.js';
import {
  createMessageSchema,
  listMessagesQuerySchema,
  type CreateMessageInput,
  type ListMessagesQuery,
} from './tickets.schemas.js';

const uuid = z.uuid();

@Controller('tickets/:ticketId/messages')
export class TicketMessagesController {
  constructor(private readonly messages: TicketMessagesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('ticketId', { schema: uuid }) ticketId: string,
    @Query({ schema: listMessagesQuerySchema }) query: ListMessagesQuery,
  ) {
    return this.messages.list(user, ticketId, query);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Param('ticketId', { schema: uuid }) ticketId: string,
    @Body({ schema: createMessageSchema }) body: CreateMessageInput,
  ) {
    return this.messages.create(user, ticketId, body);
  }
}
