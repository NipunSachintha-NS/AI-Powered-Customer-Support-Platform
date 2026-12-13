import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { ArticleIndexer } from './article-indexer.service.js';
import {
  KNOWLEDGE_QUEUE,
  KnowledgeJob,
  KnowledgeQueue,
  type IndexArticleData,
} from './knowledge-queue.js';

/**
 * Runs in the API process for now. To scale it out, start more processes with
 * the same code: BullMQ hands each job to one worker.
 */
@Processor(KNOWLEDGE_QUEUE, { concurrency: 2 })
export class KnowledgeIndexProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(KnowledgeIndexProcessor.name);

  constructor(
    private readonly indexer: ArticleIndexer,
    private readonly queue: KnowledgeQueue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.queue.scheduleReconcile();
    } catch (error) {
      this.logger.warn(`Could not schedule reconcile: ${String(error)}`);
    }
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case KnowledgeJob.IndexArticle:
        return this.indexer.index((job.data as IndexArticleData).articleId);
      case KnowledgeJob.Reconcile:
        return this.reconcile();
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

  private async reconcile(): Promise<number> {
    const articles = await this.indexer.findOutOfDate();
    // A fresh id per sweep, so an article whose earlier job failed for good
    // (and is still kept in Redis) gets a new attempt
    const sweep = `r${Date.now()}`;
    for (const { id, version } of articles) {
      await this.queue.indexArticle(id, version, sweep);
    }
    if (articles.length > 0) {
      this.logger.log(`Reconcile queued ${articles.length} article(s)`);
    }
    return articles.length;
  }
}
