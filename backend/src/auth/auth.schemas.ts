import { z } from 'zod';

const email = z.email().trim().toLowerCase().max(254);
// Upper bound keeps hashing cost bounded for huge inputs
const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128);

export const registerSchema = z.object({
  organizationName: z.string().trim().min(2).max(100),
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  email,
  password,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const googleLoginSchema = z.object({
  // The ID token from Google's button; real ones are about 1,200 characters
  credential: z.string().min(1).max(4096),
});
export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;
