import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AiSetupModule } from '../ai/ai-setup.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ArticleIndexer } from './article-indexer.service.js';
import { ArticlesController } from './articles.controller.js';
import { ArticlesService } from './articles.service.js';
import { KnowledgeIndexProcessor } from './knowledge-index.processor.js';
import { KnowledgeSearchController } from './knowledge-search.controller.js';
import { KnowledgeSearchService } from './knowledge-search.service.js';
import { KNOWLEDGE_QUEUE, KnowledgeQueue } from './knowledge-queue.js';

@Module({
  imports: [
    BullModule.registerQueue({ name: KNOWLEDGE_QUEUE }),
    AiSetupModule,
    AuditModule,
  ],
  controllers: [ArticlesController, KnowledgeSearchController],
  providers: [
    ArticlesService,
    ArticleIndexer,
    KnowledgeQueue,
    KnowledgeIndexProcessor,
    KnowledgeSearchService,
  ],
  exports: [ArticlesService, KnowledgeSearchService],
})
export class KnowledgeModule {}
