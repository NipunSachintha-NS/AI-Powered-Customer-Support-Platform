import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { TriageModule } from '../triage/triage.module.js';
import { TicketMessagesController } from './ticket-messages.controller.js';
import { TicketMessagesService } from './ticket-messages.service.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [TriageModule, NotificationsModule],
  controllers: [TicketsController, TicketMessagesController],
  providers: [TicketsService, TicketMessagesService],
  exports: [TicketsService],
})
export class TicketsModule {}
