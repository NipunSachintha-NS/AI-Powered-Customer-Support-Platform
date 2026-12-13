import { AiService } from '@nestjs/ai';
import { Injectable, Logger } from '@nestjs/common';
import { ArticleStatus, Prisma } from '../generated/prisma/client.js';
import { AiSettings, EMBEDDING_DIMENSIONS } from '../ai/ai-settings.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { chunkArticle, type Chunk } from './chunker.js';

export type IndexOutcome =
  'indexed' | 'removed' | 'up-to-date' | 'stale' | 'missing';

/** The text embedded for a chunk: its headings give the text its topic. */
export const embeddingInput = (chunk: Pick<Chunk, 'heading' | 'content'>) =>
  `${chunk.heading}\n\n${chunk.content}`;

/** pgvector's text format: [0.1,0.2,...] */
export function toVectorLiteral(vector: number[]): string {
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Expected ${EMBEDDING_DIMENSIONS} dimensions, got ${vector.length}`,
    );
  }
  return `[${vector.join(',')}]`;
}

/**
 * Keeps article_chunks in line with articles: a published article has the
 * chunks of its current version, embedded with the current model (when AI is
 * configured); any other article has none.
 */
@Injectable()
export class ArticleIndexer {
  private readonly logger = new Logger(ArticleIndexer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly settings: AiSettings,
  ) {}

  async index(articleId: string): Promise<IndexOutcome> {
    try {
      return await this.run(articleId);
    } catch (error) {
      // Shown to staff as "failed"; the job is retried with backoff
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.$executeRaw`
        UPDATE articles SET index_error = ${message.slice(0, 500)}
        WHERE id = ${articleId}::uuid`;
      throw error;
    }
  }

  /** Ids and versions of articles whose chunks are out of date. */
  async findOutOfDate(limit = 500): Promise<{ id: string; version: number }[]> {
    const model = this.settings.enabled ? this.settings.embeddingModel : null;
    const wrongModel = model
      ? Prisma.sql`OR (a.status = 'PUBLISHED' AND EXISTS (
          SELECT 1 FROM article_chunks c
          WHERE c.article_id = a.id AND c.embedding_model IS DISTINCT FROM ${model}))`
      : Prisma.empty;
    return this.prisma.$queryRaw`
      SELECT a.id, a.version FROM articles a
      WHERE (a.status = 'PUBLISHED' AND a.indexed_version IS DISTINCT FROM a.version)
         OR (a.status <> 'PUBLISHED' AND a.indexed_version IS NOT NULL)
         ${wrongModel}
      ORDER BY a.id
      LIMIT ${limit}`;
  }

  private async run(articleId: string): Promise<IndexOutcome> {
    const article = await this.prisma.article.findUnique({
      where: { id: articleId },
      select: {
        organizationId: true,
        title: true,
        body: true,
        status: true,
        version: true,
        indexedVersion: true,
      },
    });
    if (!article) return 'missing';

    if (article.status !== ArticleStatus.PUBLISHED) {
      if (article.indexedVersion === null) return 'up-to-date';
      await this.prisma.$transaction([
        this.prisma.articleChunk.deleteMany({ where: { articleId } }),
        // Raw SQL: indexing is not an edit, so updated_at stays as it is
        this.prisma.$executeRaw`
          UPDATE articles SET indexed_version = NULL, index_error = NULL
          WHERE id = ${articleId}::uuid AND status <> 'PUBLISHED'`,
      ]);
      return 'removed';
    }

    const model = this.settings.enabled ? this.settings.embeddingModel : null;
    if (
      article.indexedVersion === article.version &&
      (await this.chunksUseModel(articleId, model))
    ) {
      return 'up-to-date';
    }

    const chunks = chunkArticle(article.title, article.body);
    // The slow part, done before the transaction so no lock is held meanwhile
    const vectors =
      model && chunks.length > 0
        ? (
            await this.ai.embedMany({
              values: chunks.map(embeddingInput),
              label: 'index-article',
            })
          ).embeddings
        : null;

    const applied = await this.prisma.$transaction(async (tx) => {
      // Only if the article is still the version we chunked. An edit made
      // while we were embedding has its own job; this one must not undo it.
      const current = await tx.$executeRaw`
        UPDATE articles SET indexed_version = version, index_error = NULL
        WHERE id = ${articleId}::uuid AND version = ${article.version}
          AND status = 'PUBLISHED'`;
      if (current === 0) return false;

      await tx.articleChunk.deleteMany({ where: { articleId } });
      if (chunks.length === 0) return true;
      const rows = await tx.articleChunk.createManyAndReturn({
        data: chunks.map((chunk) => ({
          articleId,
          organizationId: article.organizationId,
          position: chunk.position,
          heading: chunk.heading,
          content: chunk.content,
        })),
        select: { id: true, position: true },
      });
      if (vectors) {
        const values = rows.map(
          (row) =>
            Prisma.sql`(${row.id}::uuid, ${toVectorLiteral(vectors[row.position]!)})`,
        );
        await tx.$executeRaw`
          UPDATE article_chunks AS c
          SET embedding = v.embedding::vector, embedding_model = ${model}
          FROM (VALUES ${Prisma.join(values)}) AS v(id, embedding)
          WHERE c.id = v.id`;
      }
      return true;
    });

    if (applied) {
      this.logger.log(
        `Indexed article ${articleId} v${article.version}: ${chunks.length} chunks${vectors ? '' : ' (keyword only)'}`,
      );
    }
    return applied ? 'indexed' : 'stale';
  }

  /** True when every chunk was embedded by `model` (or AI is off: nothing to redo). */
  private async chunksUseModel(
    articleId: string,
    model: string | null,
  ): Promise<boolean> {
    if (!model) return true;
    const stale = await this.prisma.articleChunk.count({
      where: {
        articleId,
        OR: [{ embeddingModel: null }, { embeddingModel: { not: model } }],
      },
    });
    return stale === 0;
  }
}
