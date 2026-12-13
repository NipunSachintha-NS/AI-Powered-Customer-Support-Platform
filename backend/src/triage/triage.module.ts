import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AiSetupModule } from '../ai/ai-setup.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { TicketTriageService } from './ticket-triage.service.js';
import { TriageProcessor } from './triage.processor.js';
import { TRIAGE_QUEUE, TriageQueue } from './triage-queue.js';

/** AI triage of new tickets, in the background. TicketsModule queues the jobs. */
@Module({
  imports: [
    BullModule.registerQueue({ name: TRIAGE_QUEUE }),
    AiSetupModule,
    NotificationsModule,
  ],
  providers: [TriageQueue, TicketTriageService, TriageProcessor],
  exports: [TriageQueue],
})
export class TriageModule {}
