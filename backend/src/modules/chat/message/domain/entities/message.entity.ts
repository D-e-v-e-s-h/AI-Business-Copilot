/**
 * Message entity — Architecture_Design.excalidraw "Collection 3: messages":
 * `messageId, conversationId, companyId, applicationId, userId, senderType,
 * content, contentType, status, toolsUsed, metadata, createdAt`. As with the
 * Conversation entity the excalidraw list is authoritative over PROJECT_CONTEXT.md
 * Chapter 4's shorter one (which names a singular `toolUsed` and omits
 * senderType/status/metadata).
 *
 * Frozen storage rules from the same note:
 *   "Store only raw Markdown/text. Do not store HTML. Do not store complete API
 *    responses. metadata is for debugging and future expansion."
 *
 * `userId` is the *conversation owner* on both USER and AI messages — an AI
 * reply belongs to the user it was generated for, which is what makes
 * ownership-scoped message queries possible without a join.
 */
export const SENDER_TYPES = ["USER", "AI"] as const;

export type SenderType = (typeof SENDER_TYPES)[number];

export const MESSAGE_CONTENT_TYPES = ["TEXT", "MARKDOWN"] as const;

export type MessageContentType = (typeof MESSAGE_CONTENT_TYPES)[number];

export const MESSAGE_STATUSES = ["PENDING", "COMPLETED", "FAILED"] as const;

export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export interface Message {
  messageId: string;
  conversationId: string;
  companyId: string;
  applicationId: string;
  userId: string;
  senderType: SenderType;
  content: string;
  contentType: MessageContentType;
  status: MessageStatus;
  /** Tool identifiers the workflow used to answer — never the API response itself. */
  toolsUsed: string[];
  /** Debug-only (excalidraw note); deliberately not exposed through any response DTO. */
  metadata: Record<string, unknown>;
  createdAt: string;
}
