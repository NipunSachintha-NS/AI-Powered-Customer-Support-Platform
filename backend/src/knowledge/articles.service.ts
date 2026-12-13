import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ArticleStatus,
  AuditAction,
  AuditTargetType,
  Prisma,
  Role,
} from '../generated/prisma/client.js';
import { AuditService, type AuditEntry } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { isManager, isStaff } from '../common/roles.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { personSelect } from '../tickets/tickets.service.js';
import type {
  CreateArticleInput,
  ListArticlesQuery,
  UpdateArticleInput,
} from './articles.schemas.js';
import { KnowledgeQueue } from './knowledge-queue.js';
import { excerpt } from './markdown.js';

const articleSelect = {
  id: true,
  title: true,
  body: true,
  status: true,
  version: true,
  indexedVersion: true,
  indexError: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  author: { select: personSelect },
} as const satisfies Prisma.ArticleSelect;

type ArticleRow = Prisma.ArticleGetPayload<{ select: typeof articleSelect }>;

/**
 * Whether search and AI answers use the current text of a published article:
 * INDEXED, PENDING (queued or running) or FAILED (being retried). Null for
 * drafts. Staff only.
 */
export type IndexState = 'INDEXED' | 'PENDING' | 'FAILED';

function present(actor: AuthUser, row: ArticleRow) {
  const { indexedVersion, indexError, ...article } = row;
  let indexState: IndexState | null = null;
  if (article.status === ArticleStatus.PUBLISHED) {
    indexState =
      indexedVersion === article.version
        ? 'INDEXED'
        : indexError
          ? 'FAILED'
          : 'PENDING';
  }
  return isStaff(actor.role) ? { ...article, indexState } : article;
}

/** Lists carry a plain-text excerpt instead of the whole body. */
const toListItem = (actor: AuthUser, row: ArticleRow) => {
  const { body, ...article } = present(actor, row);
  return { ...article, excerpt: excerpt(body) };
};

const articleTarget = (article: { id: string; title: string }) => ({
  type: AuditTargetType.ARTICLE,
  id: article.id,
  label: article.title,
});

/**
 * Who may do what:
 * - customers read published articles;
 * - agents read everything, write drafts and edit drafts;
 * - managers also publish, unpublish, edit published articles and delete.
 */
@Injectable()
export class ArticlesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: KnowledgeQueue,
    private readonly audit: AuditService,
  ) {}

  /** Newest first, by UUIDv7 id. */
  async list(actor: AuthUser, query: ListArticlesQuery) {
    const rows = await this.prisma.article.findMany({
      where: {
        organizationId: actor.organizationId,
        status:
          actor.role === Role.CUSTOMER ? ArticleStatus.PUBLISHED : query.status,
        ...(query.search && {
          title: { contains: query.search, mode: 'insensitive' },
        }),
        ...(query.cursor && { id: { lt: query.cursor } }),
      },
      select: articleSelect,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      data: page.map((row) => toListItem(actor, row)),
      nextCursor: hasMore ? page.at(-1)!.id : null,
    };
  }

  async findOne(actor: AuthUser, id: string) {
    return present(actor, await this.load(actor, id));
  }

  private async load(actor: AuthUser, id: string): Promise<ArticleRow> {
    const article = await this.prisma.article.findFirst({
      where: {
        id,
        organizationId: actor.organizationId,
        ...(actor.role === Role.CUSTOMER && {
          status: ArticleStatus.PUBLISHED,
        }),
      },
      select: articleSelect,
    });
    if (!article) throw new NotFoundException('Article not found');
    return article;
  }

  async create(actor: AuthUser, input: CreateArticleInput) {
    const status = input.status ?? ArticleStatus.DRAFT;
    this.assertCanSetStatus(actor, status);
    const article = await this.prisma.$transaction(async (tx) => {
      const article = await tx.article.create({
        data: {
          organizationId: actor.organizationId,
          authorId: actor.id,
          title: input.title,
          body: input.body,
          status,
          publishedAt: status === ArticleStatus.PUBLISHED ? new Date() : null,
        },
        select: articleSelect,
      });
      if (status === ArticleStatus.PUBLISHED) {
        await this.audit.record(tx, {
          organizationId: actor.organizationId,
          actor,
          action: AuditAction.ARTICLE_PUBLISHED,
          target: articleTarget(article),
        });
      }
      return article;
    });
    if (status === ArticleStatus.PUBLISHED) {
      await this.queue.indexArticle(article.id, article.version);
    }
    return present(actor, article);
  }

  async update(
    actor: AuthUser,
    id: string,
    { version, ...input }: UpdateArticleInput,
  ) {
    const current = await this.load(actor, id);
    if (!isManager(actor.role) && current.status !== ArticleStatus.DRAFT) {
      throw new ForbiddenException('Only managers can edit published articles');
    }
    if (input.status) this.assertCanSetStatus(actor, input.status);

    const data: Prisma.ArticleUpdateManyMutationInput = {
      ...input,
      version: { increment: 1 },
    };
    if (input.status && input.status !== current.status) {
      data.publishedAt =
        input.status === ArticleStatus.PUBLISHED ? new Date() : null;
    }

    // Optimistic locking: the write only happens if nobody saved in between.
    // Checking `version` here also makes the status read above safe to use.
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.article.updateMany({
        where: { id, organizationId: actor.organizationId, version },
        data,
      });
      if (count === 0) {
        throw new ConflictException(
          'Someone else changed this article. Reload it to see their changes.',
        );
      }
      const entry = this.describeUpdate(actor, current, input);
      if (entry) await this.audit.record(tx, entry);
    });
    // Published before or after: search must follow (or forget) the new text
    const status = input.status ?? current.status;
    if (
      current.status === ArticleStatus.PUBLISHED ||
      status === ArticleStatus.PUBLISHED
    ) {
      await this.queue.indexArticle(id, version + 1);
    }
    return this.findOne(actor, id);
  }

  /**
   * What the audit log says about an update: publishing, unpublishing, or a
   * change to the text customers read and AI answers are grounded in. Edits
   * to drafts are routine and not logged.
   */
  private describeUpdate(
    actor: AuthUser,
    current: ArticleRow,
    input: Omit<UpdateArticleInput, 'version'>,
  ): AuditEntry | null {
    const title = input.title ?? current.title;
    const entry = (
      action: AuditAction,
      metadata?: Prisma.InputJsonObject,
    ): AuditEntry => ({
      organizationId: actor.organizationId,
      actor,
      action,
      target: articleTarget({ id: current.id, title }),
      metadata,
    });

    const status = input.status ?? current.status;
    if (status !== current.status) {
      return entry(
        status === ArticleStatus.PUBLISHED
          ? AuditAction.ARTICLE_PUBLISHED
          : AuditAction.ARTICLE_UNPUBLISHED,
      );
    }
    if (status !== ArticleStatus.PUBLISHED) return null;

    const changed = (['title', 'body'] as const).filter(
      (field) => input[field] !== undefined && input[field] !== current[field],
    );
    if (changed.length === 0) return null;
    return entry(AuditAction.ARTICLE_UPDATED, {
      fields: changed,
      ...(title !== current.title && { from: current.title, to: title }),
    });
  }

  async remove(actor: AuthUser, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const [article] = await tx.$queryRaw<
        { title: string; status: ArticleStatus }[]
      >`
        DELETE FROM articles
        WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid
        RETURNING title, status`;
      if (!article) throw new NotFoundException('Article not found');
      await this.audit.record(tx, {
        organizationId: actor.organizationId,
        actor,
        action: AuditAction.ARTICLE_DELETED,
        target: articleTarget({ id, title: article.title }),
        metadata: { status: article.status },
      });
    });
  }

  private assertCanSetStatus(actor: AuthUser, status: ArticleStatus): void {
    if (status === ArticleStatus.PUBLISHED && !isManager(actor.role)) {
      throw new ForbiddenException('Only managers can publish articles');
    }
  }
}
