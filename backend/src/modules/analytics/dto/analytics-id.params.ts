import { z } from "zod";

export const analyticsIdParamsSchema = z
  .object({
    analyticsId: z.string().trim().min(1, "analyticsId is required")
  })
  .strict();

export type AnalyticsIdParams = z.infer<typeof analyticsIdParamsSchema>;
