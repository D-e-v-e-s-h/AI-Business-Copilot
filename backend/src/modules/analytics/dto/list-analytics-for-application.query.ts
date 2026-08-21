import { z } from "zod";

export const listAnalyticsForApplicationQuerySchema = z
  .object({
    from: z.string().date("from must be a valid date (YYYY-MM-DD)").optional(),
    to: z.string().date("to must be a valid date (YYYY-MM-DD)").optional(),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20)
  })
  .strict();

export type ListAnalyticsForApplicationQuery = z.infer<typeof listAnalyticsForApplicationQuerySchema>;
