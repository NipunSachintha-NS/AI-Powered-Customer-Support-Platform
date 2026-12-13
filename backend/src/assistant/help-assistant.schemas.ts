import { z } from 'zod';

/** Kept short: each turn costs tokens, and old turns rarely matter. */
export const MAX_TURNS = 12;

/**
 * The conversation so far, held by the browser: the server keeps no state.
 * It's the customer's own conversation, so an edited "assistant" turn can
 * only mislead themselves; answers still come from the articles only.
 */
export const askSchema = z.strictObject({
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(2_000),
      }),
    )
    .min(1)
    .max(MAX_TURNS)
    .refine((messages) => messages.at(-1)?.role === 'user', {
      message: 'The last message must be the question to answer',
    }),
});
export type AskInput = z.infer<typeof askSchema>;
