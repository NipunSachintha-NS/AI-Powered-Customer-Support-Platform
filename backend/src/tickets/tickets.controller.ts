import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import {
  createTicketSchema,
  listTicketsQuerySchema,
  updateTicketSchema,
  type CreateTicketInput,
  type ListTicketsQuery,
  type UpdateTicketInput,
} from './tickets.schemas.js';
import { TicketsService } from './tickets.service.js';

const uuid = z.uuid();

/**
 * Open to every signed-in user. What each role may see and change is decided
 * in TicketsService, because it depends on the ticket (a customer's own
 * ticket, an agent's assignment), not just on the route.
 */
@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createTicketSchema }) body: CreateTicketInput,
  ) {
    return this.tickets.create(user, body);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listTicketsQuerySchema }) query: ListTicketsQuery,
  ) {
    return this.tickets.list(user, query);
  }

  // Declared before ":id" so it isn't captured by it
  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.tickets.summary(user);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
  ) {
    return this.tickets.findOne(user, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: uuid }) id: string,
    @Body({ schema: updateTicketSchema }) body: UpdateTicketInput,
  ) {
    return this.tickets.update(user, id, body);
  }
}
