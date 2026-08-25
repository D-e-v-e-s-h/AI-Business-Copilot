import { z } from "zod";

/**
 * Excalidraw Chat API table: "PATCH /api/chat/conversations/:conversationId —
 * Update conversation (e.g., title)." Title is the only client-updatable field:
 * status has its own dedicated archive/delete routes, and every other field is
 * server-owned.
 */
export const updateConversationRequestSchema = z
  .object({
    title: z.string().trim().min(1, "title is required").max(200, "title must be 200 characters or fewer")
  })
  .strict();

export type UpdateConversationRequest = z.infer<typeof updateConversationRequestSchema>;
