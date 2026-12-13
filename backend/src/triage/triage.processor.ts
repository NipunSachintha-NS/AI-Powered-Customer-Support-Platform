import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { AiSettings } from '../ai/ai-settings.js';
import { TicketTriageService } from './ticket-triage.service.js';
import {
  TRIAGE_QUEUE,
  TriageJob,
  TriageQueue,
  type TriageTicketData,
} from './triage-queue.js';

@Processor(TRIAGE_QUEUE, { concurrency: 4 })
export class TriageProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(TriageProcessor.name);

  constructor(
    private readonly triage: TicketTriageService,
    private readonly queue: TriageQueue,
    private readonly ai: AiSettings,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.queue.scheduleSweep();
    } catch (error) {
      this.logger.warn(`Could not schedule the triage sweep: ${String(error)}`);
    }
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case TriageJob.TriageTicket:
        return this.triage.triage((job.data as TriageTicketData).ticketId);
      case TriageJob.Sweep:
        return this.sweep();
      default:
        throw new Error(`Unknown job ${job.name}`);
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error): void {
    this.logger.warn(
      `Job ${job?.name} ${job?.id} failed (attempt ${job?.attemptsMade}): ${error.message}`,
    );
  }

  private async sweep(): Promise<number> {
    if (!this.ai.enabled) return 0;
    const ids = await this.triage.findUntriaged();
    for (const id of ids) await this.queue.triage(id);
    if (ids.length > 0) this.logger.log(`Sweep queued ${ids.length} ticket(s)`);
    return ids.length;
  }
}
