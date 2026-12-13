import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ArticleStatus, Prisma, Role } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { isManager } from '../common/roles.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { personSelect } from '../tickets/tickets.service.js';
import type {
  CreateArticleInput,
  ListArticlesQuery,
  UpdateArticleInput,
} from './articles.schemas.js';
import { excerpt } from './markdown.js';

const articleSelect = {
  id: true,
  title: true,
  body: true,
  status: true,
  version: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  author: { select: personSelect },
} as const satisfies Prisma.ArticleSelect;

type ArticleRow = Prisma.ArticleGetPayload<{ select: typeof articleSelect }>;

/** Lists carry a plain-text excerpt instead of the whole body. */
const toListItem = ({ body, ...article }: ArticleRow) => ({
  ...article,
  excerpt: excerpt(body),
});

/**
 * Who may do what:
 * - customers read published articles;
 * - agents read everything, write drafts and edit drafts;
 * - managers also publish, unpublish, edit published articles and delete.
 */
@Injectable()
export class ArticlesService {
  constructor(private readonly prisma: PrismaService) {}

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
      data: page.map(toListItem),
      nextCursor: hasMore ? page.at(-1)!.id : null,
    };
  }

  async findOne(actor: AuthUser, id: string): Promise<ArticleRow> {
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

  create(actor: AuthUser, input: CreateArticleInput): Promise<ArticleRow> {
    const status = input.status ?? ArticleStatus.DRAFT;
    this.assertCanSetStatus(actor, status);
    return this.prisma.article.create({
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
  }

  async update(
    actor: AuthUser,
    id: string,
    { version, ...input }: UpdateArticleInput,
  ): Promise<ArticleRow> {
    const current = await this.findOne(actor, id);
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
    const { count } = await this.prisma.article.updateMany({
      where: { id, organizationId: actor.organizationId, version },
      data,
    });
    if (count === 0) {
      throw new ConflictException(
        'Someone else changed this article. Reload it to see their changes.',
      );
    }
    return this.findOne(actor, id);
  }

  async remove(actor: AuthUser, id: string): Promise<void> {
    const { count } = await this.prisma.article.deleteMany({
      where: { id, organizationId: actor.organizationId },
    });
    if (count === 0) throw new NotFoundException('Article not found');
  }

  private assertCanSetStatus(actor: AuthUser, status: ArticleStatus): void {
    if (status === ArticleStatus.PUBLISHED && !isManager(actor.role)) {
      throw new ForbiddenException('Only managers can publish articles');
    }
  }
}
