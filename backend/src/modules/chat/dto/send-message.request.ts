import { z } from "zod";

export const sendMessageRequestSchema = z
  .object({
    message: z.string().trim().min(1, "message is required").max(4000, "message must be 4000 characters or fewer")
  })
  .strict();

export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;
