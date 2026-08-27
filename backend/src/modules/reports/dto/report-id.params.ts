import { z } from "zod";

/**
 * `reportId` is `report:<reportSettingId>:<reportDate>`, so it legitimately
 * contains colons — a valid Firestore document id and a valid URL path segment.
 * Nothing here parses it: the id is looked up whole, company-scoped, and an
 * unknown or malformed value is simply a 404.
 */
export const reportIdParamsSchema = z
  .object({
    reportId: z.string().trim().min(1, "reportId is required")
  })
  .strict();

export type ReportIdParams = z.infer<typeof reportIdParamsSchema>;
