import { z } from 'zod';
import {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../generated/prisma/client.js';

const subject = z.string().trim().min(3).max(200);
const description = z.string().trim().min(1).max(10_000);

// strictObject: a misspelt optional field (e.g. "assigneId") is an error, not silently ignored
export const createTicketSchema = z.strictObject({
  subject,
  description,
  // Staff-only fields. TicketsService rejects them from customers.
  priority: z.enum(TicketPriority).optional(),
  customerId: z.uuid().optional(),
  assigneeId: z.uuid().optional(),
  teamId: z.uuid().optional(),
});
export type CreateTicketInput = z.infer<typeof createTicketSchema>;

export const updateTicketSchema = z
  .strictObject({
    subject,
    status: z.enum(TicketStatus),
    priority: z.enum(TicketPriority),
    category: z.enum(TicketCategory).nullable(),
    assigneeId: z.uuid().nullable(),
    teamId: z.uuid().nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;

/** `?status=OPEN,IN_PROGRESS` filters by any of several statuses. */
const statusList = z
  .string()
  .transform((s) =>
    s
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.enum(TicketStatus)).min(1));

export const listTicketsQuerySchema = z.object({
  status: statusList.optional(),
  priority: z.enum(TicketPriority).optional(),
  /** A category, or "none" for tickets not categorized yet. */
  category: z.union([z.enum(TicketCategory), z.literal('none')]).optional(),
  /** A user id, "me" for my tickets, or "none" for unassigned tickets. */
  assigneeId: z
    .union([z.literal('me'), z.literal('none'), z.uuid()])
    .optional(),
  teamId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  /** Matches the subject, or the ticket number as "42" or "#42". */
  search: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.uuid().optional(),
});
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;

export const createMessageSchema = z.object({
  body: z.string().trim().min(1).max(10_000),
  /** Internal notes are visible to staff only. */
  isInternal: z.boolean().default(false),
});
export type CreateMessageInput = z.infer<typeof createMessageSchema>;

export const listMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.uuid().optional(),
});
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;
