import { createOpenAI } from '@ai-sdk/openai';
import { AiModule, type AiModuleOptions } from '@nestjs/ai';
import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import { AiSettings, EMBEDDING_DIMENSIONS } from './ai-settings.js';

const logger = new Logger('AiUsage');

/**
 * One chat model and one embedding model, both named `default`.
 * Every call is retried on 429/5xx (3 attempts, exponential backoff) and
 * times out after 30 s. Token usage is logged per call, by label.
 *
 * Without OPENAI_API_KEY the models are still registered (with a placeholder
 * key) so the app starts; AiSettings.enabled is false and the features that
 * need a model check it first instead of calling OpenAI.
 */
export function aiModuleOptions(
  config: ConfigService<Env, true>,
): AiModuleOptions {
  const openai = createOpenAI({
    apiKey: config.get('OPENAI_API_KEY', { infer: true }) ?? 'not-configured',
  });
  return {
    models: {
      default: {
        model: openai(config.get('OPENAI_CHAT_MODEL', { infer: true })),
        // GPT-5 models reason before answering, and reasoning counts as
        // output: low effort keeps drafts fast and cheap, the cap leaves room
        maxOutputTokens: 4_000,
        providerOptions: { openai: { reasoningEffort: 'low' } },
      },
    },
    defaults: { timeout: '30s', retry: { attempts: 3 } },
    embeddingModels: {
      default: {
        model: openai.embeddingModel(
          config.get('OPENAI_EMBEDDING_MODEL', { infer: true }),
        ),
        providerOptions: { openai: { dimensions: EMBEDDING_DIMENSIONS } },
      },
    },
    embeddingDefaults: { timeout: '30s', retry: { attempts: 3 } },
    onUsage: (e) =>
      logger.log(
        `${e.label ?? 'call'}: ${e.usage.inputTokens ?? 0} in / ${e.usage.outputTokens ?? 0} out tokens, ${e.durationMs} ms`,
      ),
    onEmbeddingUsage: (e) =>
      logger.log(
        `${e.label ?? 'embed'}: ${e.inputCount} values, ${e.usage.tokens} tokens, ${e.durationMs} ms`,
      ),
  };
}

@Module({
  imports: [
    AiModule.forRootAsync({
      isGlobal: true,
      // Declared up front so tests can swap them for fakes (overrideModels)
      modelNames: ['default'],
      embeddingModelNames: ['default'],
      inject: [ConfigService],
      useFactory: aiModuleOptions,
    }),
  ],
  providers: [AiSettings],
  exports: [AiSettings],
})
export class AiSetupModule {}
