import type { Conversation } from "../entities/conversation.entity.js";

/**
 * Every conversation read is scoped by company *and* user: conversations are
 * user-owned, so one user of a company may never reach another user's
 * conversation. Passing the owner into the repository (rather than checking it
 * in the use case only) keeps the isolation rule enforced at the last layer
 * before Firestore, the same way the Integration repository scopes by
 * companyId.
 */
export type ConversationOwner = {
  companyId: string;
  userId: string;
};

export type ListConversationsFilter = {
  /** Required: a conversation belongs to exactly one application, so a listing is per-application. */
  applicationId: string;
  page: number;
  limit: number;
};

export type ListConversationsResult = {
  items: Conversation[];
  total: number;
};

export interface ConversationRepository {
  /** Upsert — used for both creation and every subsequent status/title/lastMessageAt change. */
  save(conversation: Conversation): Promise<void>;

  /** Null when it does not exist, belongs to another owner, or is soft-deleted. */
  findById(owner: ConversationOwner, conversationId: string): Promise<Conversation | null>;

  /**
   * Scoped to one company + user + application. Soft-deleted conversations are
   * excluded; ordered by lastMessageAt, most recent first.
   */
  listByOwner(owner: ConversationOwner, filter: ListConversationsFilter): Promise<ListConversationsResult>;
}
