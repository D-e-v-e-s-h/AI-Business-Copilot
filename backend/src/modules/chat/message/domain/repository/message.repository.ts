import type { Message } from "../entities/message.entity.js";

/**
 * Same ownership rule as ConversationRepository: messages are reachable only by
 * the company + user that owns the conversation they belong to. Both USER and
 * AI messages carry that owner, so no join is required.
 */
export type MessageOwner = {
  companyId: string;
  userId: string;
};

export type ListMessagesFilter = {
  page: number;
  limit: number;
};

export type ListMessagesResult = {
  items: Message[];
  total: number;
};

export interface MessageRepository {
  save(message: Message): Promise<void>;

  /** Null when it does not exist or belongs to another owner. */
  findById(owner: MessageOwner, messageId: string): Promise<Message | null>;

  /** Chronological (oldest first), paginated. */
  listByConversation(owner: MessageOwner, conversationId: string, filter: ListMessagesFilter): Promise<ListMessagesResult>;

  /**
   * The newest `limit` messages, still returned in chronological order — this
   * is the Chapter 8 "Conversation Memory" read: "Chat Service -> Fetch
   * recent/relevant conversation messages -> Initialize GraphState".
   */
  listRecentByConversation(owner: MessageOwner, conversationId: string, limit: number): Promise<Message[]>;
}
