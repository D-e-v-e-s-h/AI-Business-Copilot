import { z } from "zod";

export const conversationIdParamsSchema = z
  .object({
    conversationId: z.string().trim().min(1, "conversationId is required")
  })
  .strict();

export type ConversationIdParams = z.infer<typeof conversationIdParamsSchema>;
