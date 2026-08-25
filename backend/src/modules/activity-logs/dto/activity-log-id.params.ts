import { z } from "zod";

export const activityLogIdParamsSchema = z
  .object({
    activityLogId: z.string().trim().min(1, "activityLogId is required")
  })
  .strict();

export type ActivityLogIdParams = z.infer<typeof activityLogIdParamsSchema>;
