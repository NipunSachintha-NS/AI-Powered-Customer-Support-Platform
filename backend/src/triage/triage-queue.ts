import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AiSettings } from '../ai/ai-settings.js';

export const TRIAGE_QUEUE = 'triage';

export const TriageJob = {
  /** Classify one new ticket and apply what nobody has set yet. */
  TriageTicket: 'triage-ticket',
  /** Queue recent tickets that never got a triage job. */
  Sweep: 'sweep',
} as const;

export interface TriageTicketData {
  ticketId: string;
}

/** Enqueueing must never hold up or fail the request that opened the ticket. */
const ENQUEUE_TIMEOUT_MS = 2_000;

@Injectable()
export class TriageQueue {
  private readonly logger = new Logger(TriageQueue.name);

  constructor(
    @InjectQueue(TRIAGE_QUEUE) private readonly queue: Queue,
    private readonly ai: AiSettings,
  ) {}

  /**
   * Queues triage of a ticket that was just committed. One job per ticket
   * (the job id), and never an error: if Redis is unreachable the ticket is
   * simply opened untriaged, and the sweep picks it up.
   */
  async triage(ticketId: string): Promise<void> {
    if (!this.ai.enabled) return;
    const data: TriageTicketData = { ticketId };
    try {
      await Promise.race([
        this.queue.add(TriageJob.TriageTicket, data, {
          jobId: `ticket-${ticketId}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: { age: 3_600, count: 1_000 },
          // Kept a day: the sweep's re-add is a no-op, so a ticket the model
          // keeps failing on isn't retried forever
          removeOnFail: { age: 24 * 3_600, count: 1_000 },
        }),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error('timed out')),
            ENQUEUE_TIMEOUT_MS,
          ).unref(),
        ),
      ]);
    } catch (error) {
      this.logger.warn(
        `Could not queue triage of ticket ${ticketId}: ${String(error)}`,
      );
    }
  }

  /** Runs the sweep every 10 minutes (one schedule, any number of instances). */
  async scheduleSweep(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'sweep-untriaged',
      { every: 10 * 60_000 },
      { name: TriageJob.Sweep },
    );
  }
}
