import { z } from "zod";

export const notificationIdParamsSchema = z
  .object({
    notificationId: z.string().trim().min(1, "notificationId is required")
  })
  .strict();

export type NotificationIdParams = z.infer<typeof notificationIdParamsSchema>;
