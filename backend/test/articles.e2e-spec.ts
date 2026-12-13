import { useApp, type Session } from './support/harness.js';

interface Article {
  id: string;
  title: string;
  body?: string;
  excerpt?: string;
  status: 'DRAFT' | 'PUBLISHED';
  version: number;
  publishedAt: string | null;
  author: { id: string } | null;
}

describe('Knowledge base articles (e2e)', () => {
  const { registerOrg, makeUser, get, post, patch, del, prisma } = useApp();

  let admin: Session;
  let manager: Session;
  let agent: Session;
  let customer: Session;

  beforeEach(async () => {
    admin = await registerOrg('Acme');
    manager = await makeUser(admin, 'MANAGER');
    agent = await makeUser(admin, 'AGENT');
    customer = await makeUser(admin, 'CUSTOMER');
  });

  const write = async (
    as: Session,
    fields: Partial<Article> = {},
  ): Promise<Article> =>
    (
      await post(as, '/api/articles', {
        title: 'Resetting your password',
        body: '# Reset\n\nGo to **Settings** and click *Reset password*.',
        ...fields,
      }).expect(201)
    ).body as Article;

  describe('writing', () => {
    it('lets an agent write a draft, credited to them', async () => {
      const article = await write(agent);
      expect(article).toMatchObject({
        status: 'DRAFT',
        version: 1,
        publishedAt: null,
        author: { id: agent.id },
      });
    });

    it('lets managers publish, but not agents', async () => {
      const published = await write(manager, { status: 'PUBLISHED' });
      expect(published.publishedAt).not.toBeNull();

      await post(agent, '/api/articles', {
        title: 'Sneaky',
        body: 'Publish me',
        status: 'PUBLISHED',
      }).expect(403);
      const draft = await write(agent);
      await patch(agent, `/api/articles/${draft.id}`, {
        version: 1,
        status: 'PUBLISHED',
      }).expect(403);
    });

    it('keeps agents to drafts once an article is published', async () => {
      const article = await write(manager, { status: 'PUBLISHED' });
      await patch(agent, `/api/articles/${article.id}`, {
        version: 1,
        title: 'Agent edit',
      }).expect(403);
      await patch(manager, `/api/articles/${article.id}`, {
        version: 1,
        title: 'Manager edit',
      }).expect(200);
    });

    it('rejects customers writing and bad bodies', async () => {
      await post(customer, '/api/articles', { title: 'Hi', body: 'x' }).expect(
        403,
      );
      await post(agent, '/api/articles', { title: 'ab', body: 'x' }).expect(
        400,
      );
      await post(agent, '/api/articles', {
        title: 'Valid title',
        body: 'x',
        authorId: customer.id,
      }).expect(400);
      const article = await write(agent);
      await patch(agent, `/api/articles/${article.id}`, { version: 1 }).expect(
        400,
      );
      await patch(agent, `/api/articles/${article.id}`, {
        title: 'No version',
      }).expect(400);
    });

    it('stamps publishedAt on publish and clears it on unpublish', async () => {
      const draft = await write(agent);
      const published = (
        await patch(manager, `/api/articles/${draft.id}`, {
          version: 1,
          status: 'PUBLISHED',
        }).expect(200)
      ).body as Article;
      expect(published.publishedAt).not.toBeNull();
      expect(published.version).toBe(2);

      const unpublished = (
        await patch(manager, `/api/articles/${draft.id}`, {
          version: 2,
          status: 'DRAFT',
        }).expect(200)
      ).body as Article;
      expect(unpublished.publishedAt).toBeNull();
    });
  });

  describe('optimistic locking', () => {
    it('answers 409 to an edit based on an old version', async () => {
      const article = await write(agent);
      await patch(agent, `/api/articles/${article.id}`, {
        version: 1,
        body: 'First edit',
      }).expect(200);
      const stale = await patch(manager, `/api/articles/${article.id}`, {
        version: 1,
        body: 'Edit from an old copy',
      }).expect(409);
      expect(stale.body.message).toMatch(/someone else changed/i);

      const { body } = await get(agent, `/api/articles/${article.id}`);
      expect(body).toMatchObject({ body: 'First edit', version: 2 });
    });

    it('lets exactly one of two simultaneous edits win', async () => {
      const article = await write(agent);
      const results = await Promise.all(
        ['Edit A', 'Edit B', 'Edit C'].map((title) =>
          patch(manager, `/api/articles/${article.id}`, { version: 1, title }),
        ),
      );
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409, 409,
      ]);
    });
  });

  describe('reading', () => {
    it('shows customers published articles only', async () => {
      const draft = await write(agent, { title: 'Internal draft' });
      const published = await write(manager, {
        title: 'Public article',
        status: 'PUBLISHED',
      });

      const list = await get(customer, '/api/articles?status=DRAFT').expect(
        200,
      );
      expect(list.body.data.map((a: Article) => a.id)).toEqual([published.id]);
      await get(customer, `/api/articles/${draft.id}`).expect(404);
      await get(customer, `/api/articles/${published.id}`).expect(200);

      const staff = await get(agent, '/api/articles').expect(200);
      expect(staff.body.data).toHaveLength(2);
      const drafts = await get(agent, '/api/articles?status=DRAFT').expect(200);
      expect(drafts.body.data.map((a: Article) => a.id)).toEqual([draft.id]);
    });

    it('lists excerpts instead of bodies, newest first, with search and pages', async () => {
      for (const title of ['Billing basics', 'Refund policy', 'Billing FAQ']) {
        await write(manager, { title, status: 'PUBLISHED' });
      }
      const first = await get(customer, '/api/articles?limit=2').expect(200);
      expect(first.body.data.map((a: Article) => a.title)).toEqual([
        'Billing FAQ',
        'Refund policy',
      ]);
      expect(first.body.data[0].body).toBeUndefined();
      expect(first.body.data[0].excerpt).toBe(
        'Reset. Go to Settings and click Reset password.',
      );

      const second = await get(
        customer,
        `/api/articles?limit=2&cursor=${first.body.nextCursor}`,
      ).expect(200);
      expect(second.body.data.map((a: Article) => a.title)).toEqual([
        'Billing basics',
      ]);
      expect(second.body.nextCursor).toBeNull();

      const search = await get(customer, '/api/articles?search=billing');
      expect(search.body.data).toHaveLength(2);
    });

    it('keeps organizations apart', async () => {
      const article = await write(manager, { status: 'PUBLISHED' });
      const otherAdmin = await registerOrg('Globex');
      await get(otherAdmin, `/api/articles/${article.id}`).expect(404);
      await patch(otherAdmin, `/api/articles/${article.id}`, {
        version: 1,
        title: 'Hijack',
      }).expect(404);
      await del(otherAdmin, `/api/articles/${article.id}`).expect(404);
      const list = await get(otherAdmin, '/api/articles').expect(200);
      expect(list.body.data).toHaveLength(0);
    });
  });

  describe('deleting', () => {
    it('is for managers only', async () => {
      const article = await write(agent);
      await del(agent, `/api/articles/${article.id}`).expect(403);
      await del(manager, `/api/articles/${article.id}`).expect(204);
      await get(agent, `/api/articles/${article.id}`).expect(404);
      await del(manager, `/api/articles/${article.id}`).expect(404);
    });

    it('keeps articles when their author is deleted', async () => {
      const article = await write(agent);
      await prisma().user.delete({ where: { id: agent.id } });
      const { body } = await get(admin, `/api/articles/${article.id}`).expect(
        200,
      );
      expect(body.author).toBeNull();
    });
  });
});
