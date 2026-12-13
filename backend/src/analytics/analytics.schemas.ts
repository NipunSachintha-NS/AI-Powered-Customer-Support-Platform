import { z } from 'zod';

/** An IANA time zone this runtime knows, e.g. "Europe/London" or "UTC". */
export const timeZone = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9_+\-/]+$/)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone');

export const overviewQuerySchema = z.object({
  /** The last N days, today included, in `tz` */
  days: z.coerce
    .number()
    .int()
    .refine((d) => [7, 30, 90].includes(d), 'days must be 7, 30 or 90')
    .default(30),
  /** Days start at midnight in this time zone */
  tz: timeZone.default('UTC'),
  /** Only tickets currently routed to this team */
  teamId: z.uuid().optional(),
});
export type OverviewQuery = z.infer<typeof overviewQuerySchema>;
