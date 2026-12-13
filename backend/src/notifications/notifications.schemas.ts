import { z } from 'zod';

export const listNotificationsQuerySchema = z.object({
  unread: z.stringbool().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.uuid().optional(),
});
export type ListNotificationsQuery = z.infer<
  typeof listNotificationsQuerySchema
>;

/** Marks some (ids), one ticket's, or with an empty body all notifications read. */
export const markReadSchema = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100).optional(),
  ticketId: z.uuid().optional(),
});
export type MarkReadInput = z.infer<typeof markReadSchema>;
