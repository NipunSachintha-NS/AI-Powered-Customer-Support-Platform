import { FakeEmbeddingModel, providerError } from '@nestjs/ai/testing';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { eventually } from './support/eventually.js';
import { hashEmbedding } from './support/fake-ai.js';
import { useApp, type AppOptions, type Session } from './support/harness.js';

interface ChunkRow {
  heading: string;
  content: string;
  embedded: boolean;
  embedding_model: string | null;
}

const ARTICLE = {
  title: 'Resetting your password',
  body: [
    'You can reset your password yourself.',
    '## By email',
    'Click **Forgot password** on the sign-in page.',
    '## By phone',
    'Call support and confirm your identity.',
  ].join('\n'),
};

function setup(options: AppOptions = {}) {
  const app = useApp(options);
  const ctx = { ...app, admin: undefined as unknown as Session };

  beforeEach(async () => {
    ctx.admin = await app.registerOrg('Acme');
  });

  const chunks = (prisma: PrismaService, articleId: string) =>
    prisma.$queryRaw<ChunkRow[]>`
      SELECT heading, content, embedding IS NOT NULL AS embedded, embedding_model
      FROM article_chunks WHERE article_id = ${articleId}::uuid ORDER BY position`;

  /** Waits until the article reports INDEXED at `version`, then returns its chunks. */
  const indexed = async (id: string, version: number) => {
    await eventually(async () => {
      const { body } = await app.get(ctx.admin, `/api/articles/${id}`);
      expect(body).toMatchObject({ version, indexState: 'INDEXED' });
    });
    return chunks(app.prisma(), id);
  };

  const publish = async (fields = ARTICLE) =>
    (
      await app
        .post(ctx.admin, '/api/articles', { ...fields, status: 'PUBLISHED' })
        .expect(201)
    ).body as { id: string; indexState: string };

  return { ...ctx, ctx, chunks, indexed, publish };
}

describe('Knowledge indexing (e2e)', () => {
  describe('with AI configured', () => {
    const t = setup();

    it('chunks and embeds an article when it is published', async () => {
      const article = await t.publish();
      expect(article.indexState).toBe('PENDING');

      const rows = await t.indexed(article.id, 1);
      expect(rows).toEqual([
        {
          heading: 'Resetting your password',
          content: 'You can reset your password yourself.',
          embedded: true,
          embedding_model: 'test-embedding',
        },
        expect.objectContaining({
          heading: 'Resetting your password › By email',
          content: 'Click Forgot password on the sign-in page.',
        }),
        expect.objectContaining({
          heading: 'Resetting your password › By phone',
          content: 'Call support and confirm your identity.',
        }),
      ]);
    });

    it('never indexes drafts', async () => {
      const { body } = await t
        .post(t.ctx.admin, '/api/articles', ARTICLE)
        .expect(201);
      expect(body.indexState).toBeNull();
      // Give a (wrongly) queued job time to run
      await new Promise((r) => setTimeout(r, 500));
      expect(await t.chunks(t.prisma(), body.id)).toEqual([]);
    });

    it('re-indexes an edited article with its new text only', async () => {
      const article = await t.publish();
      await t.indexed(article.id, 1);

      await t
        .patch(t.ctx.admin, `/api/articles/${article.id}`, {
          version: 1,
          body: '## New section\nEverything changed.',
        })
        .expect(200);
      const rows = await t.indexed(article.id, 2);
      expect(rows.map((r) => [r.heading, r.content])).toEqual([
        ['Resetting your password › New section', 'Everything changed.'],
      ]);
    });

    it('drops the chunks when an article is unpublished or deleted', async () => {
      const article = await t.publish();
      await t.indexed(article.id, 1);

      const { body } = await t
        .patch(t.ctx.admin, `/api/articles/${article.id}`, {
          version: 1,
          status: 'DRAFT',
        })
        .expect(200);
      expect(body.indexState).toBeNull();
      await eventually(async () => {
        expect(await t.chunks(t.prisma(), article.id)).toEqual([]);
      });

      const other = await t.publish({ ...ARTICLE, title: 'Another one' });
      await t.indexed(other.id, 1);
      await t.del(t.ctx.admin, `/api/articles/${other.id}`).expect(204);
      expect(await t.chunks(t.prisma(), other.id)).toEqual([]);
    });

    it('keeps the latest text when an edit lands while the old one is embedding', async () => {
      const article = await t.publish();
      // No wait: version 2 is saved while version 1 may still be in flight
      await t
        .patch(t.ctx.admin, `/api/articles/${article.id}`, {
          version: 1,
          body: 'Only the second version.',
        })
        .expect(200);
      const rows = await t.indexed(article.id, 2);
      expect(rows.map((r) => r.content)).toEqual(['Only the second version.']);
    });

    it('does not touch updatedAt when indexing', async () => {
      const article = await t.publish();
      const before = (await t.get(t.ctx.admin, `/api/articles/${article.id}`))
        .body.updatedAt;
      await t.indexed(article.id, 1);
      const after = (await t.get(t.ctx.admin, `/api/articles/${article.id}`))
        .body.updatedAt;
      expect(after).toBe(before);
    });
  });

  describe('with a slow embedding model', () => {
    // Each embedding takes 300 ms, so the first job is still embedding
    // version 1 when version 2 is saved and queued
    const t = setup({
      embeddings: new FakeEmbeddingModel((call) => ({
        embeddings: call.values.map(hashEmbedding),
        delay: 300,
      })),
    });

    it('never lets an older job overwrite a newer version', async () => {
      const article = await t.publish();
      await new Promise((r) => setTimeout(r, 100));
      await t
        .patch(t.ctx.admin, `/api/articles/${article.id}`, {
          version: 1,
          body: 'Second version wins.',
        })
        .expect(200);
      const rows = await t.indexed(article.id, 2);
      expect(rows.map((r) => r.content)).toEqual(['Second version wins.']);
      // And it stays that way once every job has finished
      await new Promise((r) => setTimeout(r, 800));
      const after = await t.chunks(t.prisma(), article.id);
      expect(after.map((r) => r.content)).toEqual(['Second version wins.']);
    });
  });

  describe('when the embedding provider fails for a while', () => {
    // Fails every call for 4 s (more than @nestjs/ai's own 3 attempts), then works
    let failUntil = 0;
    const t = setup({
      embeddings: new FakeEmbeddingModel((call) =>
        Date.now() < failUntil
          ? providerError(503, { message: 'Service unavailable' })
          : { embeddings: call.values.map(hashEmbedding) },
      ),
    });

    it('reports FAILED, then recovers on a later job attempt', async () => {
      failUntil = Date.now() + 4_000;
      const article = await t.publish();
      await eventually(async () => {
        const { body } = await t.get(
          t.ctx.admin,
          `/api/articles/${article.id}`,
        );
        expect(body.indexState).toBe('FAILED');
      });
      const rows = await t.indexed(article.id, 1);
      expect(rows.every((r) => r.embedded)).toBe(true);
    }, 60_000);
  });

  describe('without AI configured', () => {
    const t = setup({ aiEnabled: false });

    it('still indexes for keyword search, without embeddings', async () => {
      const article = await t.publish();
      const rows = await t.indexed(article.id, 1);
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        expect(row).toMatchObject({ embedded: false, embedding_model: null });
      }
    });
  });
});
