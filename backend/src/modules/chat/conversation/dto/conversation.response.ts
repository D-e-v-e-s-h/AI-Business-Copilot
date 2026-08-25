import type { Conversation, ConversationStatus } from "../domain/entities/conversation.entity.js";

/**
 * Chapter 9 "Database Models vs DTOs": Firestore documents are never exposed
 * directly. `companyId` and `userId` are omitted — a conversation is only ever
 * returned to the user that owns it, so echoing the ownership keys back adds
 * nothing the caller does not already know about itself.
 */
export interface ConversationResponse {
  conversationId: string;
  applicationId: string;
  title: string;
  status: ConversationStatus;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export const toConversationResponse = (conversation: Conversation): ConversationResponse => ({
  conversationId: conversation.conversationId,
  applicationId: conversation.applicationId,
  title: conversation.title,
  status: conversation.status,
  lastMessageAt: conversation.lastMessageAt,
  createdAt: conversation.createdAt,
  updatedAt: conversation.updatedAt
});
