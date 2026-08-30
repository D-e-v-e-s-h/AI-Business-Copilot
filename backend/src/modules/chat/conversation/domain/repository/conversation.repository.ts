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
  /** Upsert — used for creation and for owner-initiated title/status changes. */
  save(conversation: Conversation): Promise<void>;

  /**
   * Writes `lastMessageAt`/`updatedAt` and nothing else — Milestone 35.
   *
   * A chat turn reads its conversation, then spends seconds to minutes in the
   * workflow before recording when the last message arrived. Writing the whole
   * document back at that point replays a snapshot taken before the turn began,
   * so a rename or an archive that landed meanwhile is silently reverted — a
   * lost update, not merely a stale timestamp.
   *
   * A field-level update rather than a transaction: these two fields are the
   * only ones a turn has any business changing, so narrowing the write removes
   * the conflict entirely instead of detecting and retrying it.
   */
  touch(conversationId: string, lastMessageAt: string): Promise<void>;

  /** Null when it does not exist, belongs to another owner, or is soft-deleted. */
  findById(owner: ConversationOwner, conversationId: string): Promise<Conversation | null>;

  /**
   * Scoped to one company + user + application. Soft-deleted conversations are
   * excluded; ordered by lastMessageAt, most recent first.
   */
  listByOwner(owner: ConversationOwner, filter: ListConversationsFilter): Promise<ListConversationsResult>;
}
