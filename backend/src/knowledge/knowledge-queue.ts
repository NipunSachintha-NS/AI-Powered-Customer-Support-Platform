import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AiSettings } from '../ai/ai-settings.js';

export const KNOWLEDGE_QUEUE = 'knowledge';

export const KnowledgeJob = {
  /** Bring one article's chunks in line with its current version. */
  IndexArticle: 'index-article',
  /** Find articles whose chunks are out of date and queue them. */
  Reconcile: 'reconcile',
} as const;

export interface IndexArticleData {
  articleId: string;
}

/** Enqueueing must never hold up or fail the request that saved the article. */
const ENQUEUE_TIMEOUT_MS = 2_000;

@Injectable()
export class KnowledgeQueue {
  private readonly logger = new Logger(KnowledgeQueue.name);

  constructor(
    @InjectQueue(KNOWLEDGE_QUEUE) private readonly queue: Queue,
    private readonly ai: AiSettings,
  ) {}

  /**
   * Queues indexing of an article at `version`. The job id makes a repeat
   * request for the same version and model a no-op. If Redis is unreachable
   * the article is left as it is: the reconcile job finds it later.
   * `attempt` makes the id unique, for retries of a job that already failed.
   */
  async indexArticle(
    articleId: string,
    version: number,
    attempt?: string,
  ): Promise<void> {
    const model = this.ai.enabled ? this.ai.embeddingModel : 'keyword';
    const jobId = ['article', articleId, `v${version}`, model, attempt]
      .filter(Boolean)
      .join('-');
    const data: IndexArticleData = { articleId };
    try {
      await Promise.race([
        this.queue.add(KnowledgeJob.IndexArticle, data, {
          jobId,
          attempts: 5,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: { age: 3_600, count: 1_000 },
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
        `Could not queue indexing of article ${articleId}: ${String(error)}`,
      );
    }
  }

  /**
   * Runs reconcile now and then every 10 minutes (one schedule, any number of
   * instances). BullMQ starts an `every` schedule with one run right away.
   */
  async scheduleReconcile(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'reconcile-knowledge',
      { every: 10 * 60_000 },
      { name: KnowledgeJob.Reconcile },
    );
  }
}
