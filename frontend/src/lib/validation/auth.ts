import { z } from "zod"

// Mirrors the backend's Zod schemas, so users see errors before a round trip.
const email = z.email("Enter a valid email address").trim().toLowerCase()

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password"),
})
export type LoginValues = z.infer<typeof loginSchema>

export const registerSchema = z.object({
  organizationName: z
    .string()
    .trim()
    .min(2, "Company name must be at least 2 characters")
    .max(100),
  firstName: z.string().trim().min(1, "Enter your first name").max(50),
  lastName: z.string().trim().min(1, "Enter your last name").max(50),
  email,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
})
export type RegisterValues = z.infer<typeof registerSchema>

/** Turns a failed parse into { field: [{ message }] } for <FieldError errors>. */
export function fieldErrors(error: z.ZodError) {
  const { fieldErrors } = z.flattenError(error)
  return Object.fromEntries(
    Object.entries(fieldErrors).map(([key, messages]) => [
      key,
      (messages as string[] | undefined)?.map((message) => ({ message })) ?? [],
    ])
  ) as Record<string, { message: string }[]>
}
