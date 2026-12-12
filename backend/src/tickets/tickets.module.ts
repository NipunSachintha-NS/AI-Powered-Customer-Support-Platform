import { Module } from '@nestjs/common';
import { TicketMessagesController } from './ticket-messages.controller.js';
import { TicketMessagesService } from './ticket-messages.service.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  controllers: [TicketsController, TicketMessagesController],
  providers: [TicketsService, TicketMessagesService],
  exports: [TicketsService],
})
export class TicketsModule {}
