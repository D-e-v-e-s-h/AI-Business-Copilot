import { z } from "zod";

export const reportSettingIdParamsSchema = z
  .object({ reportSettingId: z.string().trim().min(1, "reportSettingId is required").max(200) })
  .strict();

export type ReportSettingIdParams = z.infer<typeof reportSettingIdParamsSchema>;
