import { z } from "zod"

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
