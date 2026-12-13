import { z } from 'zod';
import { ArticleStatus } from '../generated/prisma/client.js';

const title = z.string().trim().min(3).max(200);
const body = z.string().trim().min(1).max(50_000);

export const createArticleSchema = z.strictObject({
  title,
  body,
  /** Default DRAFT. Only managers can publish. */
  status: z.enum(ArticleStatus).optional(),
});
export type CreateArticleInput = z.infer<typeof createArticleSchema>;

export const updateArticleSchema = z
  .strictObject({
    /** The version the edit started from: a stale one answers 409. */
    version: z.number().int().positive(),
    title: title.optional(),
    body: body.optional(),
    status: z.enum(ArticleStatus).optional(),
  })
  .refine(
    (v) => [v.title, v.body, v.status].some((field) => field !== undefined),
    'Nothing to update',
  );
export type UpdateArticleInput = z.infer<typeof updateArticleSchema>;

export const listArticlesQuerySchema = z.object({
  /** Staff only; customers always get published articles. */
  status: z.enum(ArticleStatus).optional(),
  /** Matches the title. Use /knowledge/search for search by meaning. */
  search: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.uuid().optional(),
});
export type ListArticlesQuery = z.infer<typeof listArticlesQuerySchema>;
