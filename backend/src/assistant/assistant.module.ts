import { Module } from '@nestjs/common';
import { AiSetupModule } from '../ai/ai-setup.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { AssistantController } from './assistant.controller.js';
import { ReplySuggestionService } from './reply-suggestion.service.js';

/** AI features built on the knowledge base. */
@Module({
  imports: [AiSetupModule, KnowledgeModule],
  controllers: [AssistantController],
  providers: [ReplySuggestionService],
})
export class AssistantModule {}
