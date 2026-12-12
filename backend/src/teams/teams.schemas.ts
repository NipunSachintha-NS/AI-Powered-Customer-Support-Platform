import { z } from 'zod';

const name = z.string().trim().min(2).max(60);
/** An empty description is stored as null. */
const description = z
  .string()
  .trim()
  .max(500)
  .transform((v) => v || null);

export const createTeamSchema = z.object({
  name,
  description: description.optional(),
});
export type CreateTeamInput = z.infer<typeof createTeamSchema>;

export const updateTeamSchema = z
  .strictObject({ name, description: description.nullable() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
