import { z } from "zod";

/**
 * Architecture_Design.excalidraw's Chat API table: "Send a message (creates
 * conversation automatically if needed)", and its Chat Flow Diagram's "Is this
 * the first message? YES -> Create Conversation / NO -> Continue Existing
 * Conversation". The frozen route carries no conversationId, so the client
 * signals "continue this one" through an optional body field; omitting it
 * starts a new conversation.
 *
 * companyId/userId are never accepted from the body — they always come from the
 * JWT — and `.strict()` makes supplying them a 400 rather than something
 * silently ignored.
 */
export const sendMessageRequestSchema = z
  .object({
    message: z.string().trim().min(1, "message is required").max(4000, "message must be 4000 characters or fewer"),
    conversationId: z.string().trim().min(1, "conversationId must not be empty").optional()
  })
  .strict();

export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;
