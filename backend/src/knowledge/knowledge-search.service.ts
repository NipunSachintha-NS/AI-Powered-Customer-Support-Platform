import { AiService } from '@nestjs/ai';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { AiSettings } from '../ai/ai-settings.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toVectorLiteral } from './article-indexer.service.js';
import { excerpt } from './markdown.js';

/** Candidates each method contributes before fusion. */
const CANDIDATES = 30;
/** Reciprocal Rank Fusion constant (60 in the original paper). */
const RRF_K = 60;
/**
 * Semantic matches further than this (cosine distance, 0 = same direction,
 * 1 = unrelated) are dropped, so "nothing relevant" stays empty instead of
 * returning the least-bad article. Tuned for OpenAI text-embedding-3 models.
 */
const MAX_COSINE_DISTANCE = 0.75;

export type MatchedBy = 'keyword' | 'semantic';

export interface ChunkHit {
  chunkId: string;
  articleId: string;
  title: string;
  heading: string;
  content: string;
  score: number;
  matchedBy: MatchedBy[];
}

export interface SearchResult<T> {
  /** hybrid: keywords and meaning; keyword: AI off or unavailable just now */
  mode: 'hybrid' | 'keyword';
  hits: T[];
}

interface ChunkRow {
  chunk_id: string;
  article_id: string;
  title: string;
  heading: string;
  content: string;
  score: number;
  matched_by: MatchedBy[];
}

/**
 * Hybrid search over published article chunks of one organization:
 * - keyword: Postgres full-text search (websearch syntax, English stemming,
 *   headings weighted above text), ranked by ts_rank_cd;
 * - semantic: pgvector cosine distance between the query's embedding and the
 *   chunks' embeddings, through the HNSW index.
 * The two rankings are merged with Reciprocal Rank Fusion: score =
 * sum of 1 / (60 + rank). RRF needs no score calibration between the two
 * methods, and a chunk found by both rises to the top.
 */
@Injectable()
export class KnowledgeSearchService {
  private readonly logger = new Logger(KnowledgeSearchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly settings: AiSettings,
  ) {}

  /**
   * The best-matching chunks: what an AI answer is grounded in.
   * `keywords: 'all'` (default) matches chunks with every word, which suits a
   * short query typed in a search box. 'any' ranks chunks by how many words
   * they share, which suits a long text such as a ticket.
   */
  async searchChunks(
    organizationId: string,
    query: string,
    limit: number,
    { keywords = 'all' }: { keywords?: 'all' | 'any' } = {},
  ): Promise<SearchResult<ChunkHit>> {
    const tsquery =
      keywords === 'all'
        ? Prisma.sql`websearch_to_tsquery('english', ${query})`
        : Prisma.sql`replace(plainto_tsquery('english', ${query})::text, '&', '|')::tsquery`;
    const vector = await this.embedQuery(query);
    const semantic = vector
      ? Prisma.sql`
          SELECT id, row_number() OVER (ORDER BY distance, id) AS rank
          FROM (
            SELECT id, embedding <=> ${vector}::vector AS distance
            FROM article_chunks
            WHERE organization_id = ${organizationId}::uuid
              AND embedding_model = ${this.settings.embeddingModel}
            ORDER BY distance
            LIMIT ${CANDIDATES}
          ) nearest
          WHERE distance <= ${MAX_COSINE_DISTANCE}`
      : Prisma.sql`SELECT NULL::uuid AS id, NULL::bigint AS rank WHERE false`;

    const rows = await this.prisma.$queryRaw<ChunkRow[]>`
      WITH keyword AS (
        SELECT id, row_number() OVER (ORDER BY score DESC, id) AS rank
        FROM (
          SELECT c.id, ts_rank_cd(c.search_vector, query.q) AS score
          FROM article_chunks c, (SELECT ${tsquery} AS q) query
          WHERE c.organization_id = ${organizationId}::uuid
            AND c.search_vector @@ query.q
          ORDER BY score DESC
          LIMIT ${CANDIDATES}
        ) matches
      ),
      semantic AS (${semantic}),
      fused AS (
        SELECT id,
               sum(1.0 / (${RRF_K} + rank))::float8 AS score,
               array_agg(source ORDER BY source) AS matched_by
        FROM (
          SELECT id, rank, 'keyword' AS source FROM keyword
          UNION ALL
          SELECT id, rank, 'semantic' AS source FROM semantic
        ) ranked
        GROUP BY id
      )
      SELECT c.id AS chunk_id, c.article_id, a.title, c.heading, c.content,
             f.score, f.matched_by
      FROM fused f
      JOIN article_chunks c ON c.id = f.id
      -- Chunks of an article that was just unpublished linger until its
      -- indexing job runs: never let them out
      JOIN articles a ON a.id = c.article_id AND a.status = 'PUBLISHED'
      ORDER BY f.score DESC, c.id
      LIMIT ${limit}`;

    return {
      mode: vector ? 'hybrid' : 'keyword',
      hits: rows.map((row) => ({
        chunkId: row.chunk_id,
        articleId: row.article_id,
        title: row.title,
        heading: row.heading,
        content: row.content,
        score: row.score,
        matchedBy: row.matched_by,
      })),
    };
  }

  /** The best-matching articles, each with the snippet of its best chunk. */
  async searchArticles(
    organizationId: string,
    query: string,
    limit: number,
    options: { keywords?: 'all' | 'any' } = {},
  ) {
    const { mode, hits } = await this.searchChunks(
      organizationId,
      query,
      limit * 4,
      options,
    );
    const best = new Map<string, ChunkHit>();
    for (const hit of hits) {
      if (!best.has(hit.articleId)) best.set(hit.articleId, hit);
    }
    return {
      mode,
      hits: [...best.values()].slice(0, limit).map((hit) => ({
        articleId: hit.articleId,
        title: hit.title,
        heading: hit.heading,
        snippet: excerpt(hit.content, 220),
        score: hit.score,
        matchedBy: hit.matchedBy,
      })),
    };
  }

  /** The query's embedding, or null to search by keywords only. */
  private async embedQuery(query: string): Promise<string | null> {
    if (!this.settings.enabled) return null;
    try {
      const { embedding } = await this.ai.embed({
        value: query,
        label: 'search-query',
        // A person is waiting: fail fast and fall back to keywords
        timeout: '5s',
        retry: false,
      });
      return toVectorLiteral(embedding);
    } catch (error) {
      this.logger.warn(
        `Query embedding failed, searching by keywords only: ${String(error)}`,
      );
      return null;
    }
  }
}
