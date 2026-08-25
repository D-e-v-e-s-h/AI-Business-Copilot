import { z } from "zod";

export const messageIdParamsSchema = z
  .object({
    messageId: z.string().trim().min(1, "messageId is required")
  })
  .strict();

export type MessageIdParams = z.infer<typeof messageIdParamsSchema>;
