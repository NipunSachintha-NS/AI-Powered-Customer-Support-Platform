import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AiSetupModule } from '../ai/ai-setup.module.js';
import { ArticleIndexer } from './article-indexer.service.js';
import { ArticlesController } from './articles.controller.js';
import { ArticlesService } from './articles.service.js';
import { KnowledgeIndexProcessor } from './knowledge-index.processor.js';
import { KNOWLEDGE_QUEUE, KnowledgeQueue } from './knowledge-queue.js';

@Module({
  imports: [BullModule.registerQueue({ name: KNOWLEDGE_QUEUE }), AiSetupModule],
  controllers: [ArticlesController],
  providers: [
    ArticlesService,
    ArticleIndexer,
    KnowledgeQueue,
    KnowledgeIndexProcessor,
  ],
  exports: [ArticlesService],
})
export class KnowledgeModule {}
