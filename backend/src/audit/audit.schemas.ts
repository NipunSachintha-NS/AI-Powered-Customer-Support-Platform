import { z } from 'zod';
import { AuditAction } from '../generated/prisma/client.js';

export const listAuditLogsQuerySchema = z
  .object({
    action: z.enum(AuditAction).optional(),
    actorId: z.uuid().optional(),
    targetId: z.uuid().optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.uuid().optional(),
  })
  .refine((q) => !q.from || !q.to || new Date(q.from) <= new Date(q.to), {
    message: '"from" must be before "to"',
    path: ['from'],
  });
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
