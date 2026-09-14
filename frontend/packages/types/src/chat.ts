/** Mirrors `ConversationResponse` and `MessageResponse` from `/api/chat`. */

export const CONVERSATION_STATUSES = ["ACTIVE", "ARCHIVED", "DELETED"] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const SENDER_TYPES = ["USER", "AI"] as const;
export type SenderType = (typeof SENDER_TYPES)[number];

export const MESSAGE_CONTENT_TYPES = ["TEXT", "MARKDOWN"] as const;
export type MessageContentType = (typeof MESSAGE_CONTENT_TYPES)[number];

export const MESSAGE_STATUSES = ["PENDING", "COMPLETED", "FAILED"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export interface Conversation {
  conversationId: string;
  applicationId: string;
  title: string;
  status: ConversationStatus;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  messageId: string;
  conversationId: string;
  applicationId: string;
  senderType: SenderType;
  content: string;
  contentType: MessageContentType;
  status: MessageStatus;
  toolsUsed: string[];
  createdAt: string;
}
