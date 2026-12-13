import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';

/** Size of the article_chunks.embedding column. */
export const EMBEDDING_DIMENSIONS = 1536;

/** Whether AI is configured, and which models are in use. */
@Injectable()
export class AiSettings {
  readonly enabled: boolean;
  readonly chatModel: string;
  readonly embeddingModel: string;

  constructor(config: ConfigService<Env, true>) {
    this.enabled = Boolean(config.get('OPENAI_API_KEY', { infer: true }));
    this.chatModel = config.get('OPENAI_CHAT_MODEL', { infer: true });
    this.embeddingModel = config.get('OPENAI_EMBEDDING_MODEL', { infer: true });
  }

  /** For features that can't work without a model, such as drafting replies. */
  assertEnabled(): void {
    if (!this.enabled) {
      throw new ServiceUnavailableException(
        'AI is not configured on this server (OPENAI_API_KEY is not set)',
      );
    }
  }
}
