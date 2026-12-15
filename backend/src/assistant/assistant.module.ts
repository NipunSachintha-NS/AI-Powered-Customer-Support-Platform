import { Module } from '@nestjs/common';
import { AiSetupModule } from '../ai/ai-setup.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { AssistantController } from './assistant.controller.js';
import { HelpAssistantController } from './help-assistant.controller.js';
import { HelpAssistantService } from './help-assistant.service.js';
import { ReplySuggestionService } from './reply-suggestion.service.js';
import { TicketSummaryService } from './ticket-summary.service.js';

/** AI features built on the knowledge base. */
@Module({
  imports: [AiSetupModule, KnowledgeModule],
  controllers: [AssistantController, HelpAssistantController],
  providers: [
    ReplySuggestionService,
    TicketSummaryService,
    HelpAssistantService,
  ],
})
export class AssistantModule {}
