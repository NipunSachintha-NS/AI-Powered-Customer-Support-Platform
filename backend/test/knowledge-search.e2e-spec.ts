import { FakeEmbeddingModel, providerError } from '@nestjs/ai/testing';
import { eventually } from './support/eventually.js';
import { hashEmbedding } from './support/fake-ai.js';
import { useApp, type AppOptions, type Session } from './support/harness.js';

interface Hit {
  articleId: string;
  title: string;
  heading: string;
  snippet: string;
  matchedBy: string[];
}

const ARTICLES = {
  password: {
    title: 'Resetting your password',
    body: [
      'You can reset your password yourself in a minute.',
      '## By email',
      'Click Forgot password on the sign-in page and follow the link.',
      '## By phone',
      'Call support and confirm your identity to reset it.',
    ].join('\n'),
  },
  refund: {
    title: 'Refund policy',
    body: 'Refunds are issued within 14 days of purchase. Contact billing to request a refund.',
  },
  shipping: {
    title: 'Shipping times',
    body: 'Orders ship within 2 business days. Tracking numbers are emailed.',
  },
};

function setup(options: AppOptions = {}) {
  const app = useApp(options);
  const ctx = {
    ...app,
    admin: undefined as unknown as Session,
    customer: undefined as unknown as Session,
    ids: {} as Record<keyof typeof ARTICLES, string>,
  };

  const publish = async (
    as: Session,
    fields: { title: string; body: string },
  ) => {
    const { body } = await app
      .post(as, '/api/articles', { ...fields, status: 'PUBLISHED' })
      .expect(201);
    return body.id as string;
  };

  const waitIndexed = (as: Session, ids: string[]) =>
    eventually(async () => {
      for (const id of ids) {
        const { body } = await app.get(as, `/api/articles/${id}`);
        expect(body.indexState).toBe('INDEXED');
      }
    });

  beforeEach(async () => {
    ctx.admin = await app.registerOrg('Acme');
    ctx.customer = await app.makeUser(ctx.admin, 'CUSTOMER');
    for (const [key, fields] of Object.entries(ARTICLES)) {
      ctx.ids[key as keyof typeof ARTICLES] = await publish(ctx.admin, fields);
    }
    await waitIndexed(ctx.admin, Object.values(ctx.ids));
  });

  const search = async (
    q: string,
    as = ctx.customer,
    limit?: number,
    match?: 'all' | 'any',
  ) => {
    const params = new URLSearchParams({
      q,
      ...(limit && { limit: String(limit) }),
      ...(match && { match }),
    });
    const { body } = await app
      .get(as, `/api/knowledge/search?${params}`)
      .expect(200);
    return body as { mode: string; hits: Hit[] };
  };

  return Object.assign(ctx, { publish, waitIndexed, search });
}

describe('Knowledge search (e2e)', () => {
  describe('hybrid', () => {
    const t = setup();

    it('ranks the article matched by both keywords and meaning first', async () => {
      const { mode, hits } = await t.search('reset password');
      expect(mode).toBe('hybrid');
      expect(hits[0]).toMatchObject({
        articleId: t.ids.password,
        title: 'Resetting your password',
        matchedBy: ['keyword', 'semantic'],
      });
      expect(hits[0]!.snippet.length).toBeGreaterThan(0);
    });

    it('returns each article once, with its best section', async () => {
      const { hits } = await t.search('reset password email link');
      const ids = hits.map((h) => h.articleId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(hits[0]).toMatchObject({
        articleId: t.ids.password,
        heading: 'Resetting your password › By email',
      });
    });

    it('finds natural-language questions that keyword search misses', async () => {
      // Full-text search needs every word ("long", "arrives"...) in one chunk
      const { hits } = await t.search('how long until my refund arrives');
      expect(hits[0]).toMatchObject({
        articleId: t.ids.refund,
        matchedBy: ['semantic'],
      });
    });

    it('returns nothing when nothing is relevant', async () => {
      expect((await t.search('quantum entanglement')).hits).toEqual([]);
    });

    it('respects the limit', async () => {
      const { hits } = await t.search(
        'refund password shipping orders',
        t.customer,
        1,
      );
      expect(hits).toHaveLength(1);
    });

    it('never returns drafts, unpublished articles or other organizations', async () => {
      await t
        .post(t.admin, '/api/articles', {
          title: 'Password policy draft',
          body: 'Reset password rules, internal only.',
        })
        .expect(201);
      const otherAdmin = await t.registerOrg('Globex');
      const foreign = await t.publish(otherAdmin, {
        title: 'Password reset at Globex',
        body: 'Reset your password at Globex.',
      });
      await t.waitIndexed(otherAdmin, [foreign]);

      // Unpublish, and search at once: before its chunks are removed
      await t
        .patch(t.admin, `/api/articles/${t.ids.password}`, {
          version: 1,
          status: 'DRAFT',
        })
        .expect(200);
      const { hits } = await t.search('reset password');
      expect(hits.map((h) => h.articleId)).not.toContain(t.ids.password);
      expect(hits.map((h) => h.title)).not.toContain('Password policy draft');
      expect(hits.map((h) => h.articleId)).not.toContain(foreign);
    });

    it('validates the query and needs a signed-in user', async () => {
      await t.get(t.customer, '/api/knowledge/search?q=a').expect(400);
      await t.get(t.customer, '/api/knowledge/search').expect(400);
      await t
        .get(t.customer, '/api/knowledge/search?q=refund&limit=50')
        .expect(400);
      await t
        .get(t.customer, '/api/knowledge/search?q=refund&match=some')
        .expect(400);
      await t.http().get('/api/knowledge/search?q=refund').expect(401);
    });
  });

  describe('when the query cannot be embedded', () => {
    let failing = false;
    const t = setup({
      embeddings: new FakeEmbeddingModel((call) =>
        failing
          ? providerError(500)
          : { embeddings: call.values.map(hashEmbedding) },
      ),
    });

    it('falls back to keyword search instead of failing', async () => {
      failing = true;
      try {
        const { mode, hits } = await t.search('refund');
        expect(mode).toBe('keyword');
        expect(hits[0]).toMatchObject({
          articleId: t.ids.refund,
          matchedBy: ['keyword'],
        });
      } finally {
        failing = false;
      }
    });
  });

  describe('without AI configured', () => {
    const t = setup({ aiEnabled: false });

    it('searches by keywords', async () => {
      const { mode, hits } = await t.search('refunds');
      expect(mode).toBe('keyword');
      expect(hits.map((h) => h.articleId)).toEqual([t.ids.refund]);
    });

    it('can match any word, for text written in the customer’s own words', async () => {
      const subject = 'how can I get my refund';
      // "get" is in no article, so requiring every word finds nothing
      expect((await t.search(subject)).hits).toEqual([]);

      const { hits } = await t.search(subject, t.customer, 5, 'any');
      expect(hits.map((h) => h.articleId)).toEqual([t.ids.refund]);
    });
  });
});
