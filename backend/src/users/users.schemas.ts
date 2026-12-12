import { z } from 'zod';
import { Role } from '../generated/prisma/client.js';

const name = z.string().trim().min(1).max(50);
const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128);

export const userIdSchema = z.uuid();

export const listUsersQuerySchema = z.object({
  role: z.enum(Role).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  isActive: z.stringbool().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.uuid().optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const createUserSchema = z.object({
  email: z.email().trim().toLowerCase().max(254),
  firstName: name,
  lastName: name,
  role: z.enum(Role),
  password,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .strictObject({
    firstName: name,
    lastName: name,
    role: z.enum(Role),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const updateProfileSchema = z
  .strictObject({ firstName: name, lastName: name })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
