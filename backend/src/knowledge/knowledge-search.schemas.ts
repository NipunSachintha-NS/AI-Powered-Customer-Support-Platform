import { z } from 'zod';

export const knowledgeSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(200),
  limit: z.coerce.number().int().min(1).max(20).default(5),
  // all: every word must match (a search box). any: rank by shared words,
  // for text people write in their own words, such as a ticket subject.
  match: z.enum(['all', 'any']).default('all'),
});
export type KnowledgeSearchQuery = z.infer<typeof knowledgeSearchQuerySchema>;
