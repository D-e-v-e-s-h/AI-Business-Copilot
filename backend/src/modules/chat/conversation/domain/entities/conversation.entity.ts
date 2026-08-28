/**
 * Conversation entity — Architecture_Design.excalidraw "Collection 2:
 * conversations": `conversationId, companyId, applicationId, userId, title,
 * status, lastMessageAt, createdAt, updatedAt`. The excalidraw field list is
 * authoritative over PROJECT_CONTEXT.md Chapter 4's older list (same precedent
 * as Milestone 8's Integration entity), which is why `lastMessageAt` is present.
 *
 * "One conversation belongs to exactly one application" — `applicationId` is
 * never re-pointed after creation, and a conversation is owned by exactly one
 * user of one company: every read is scoped by companyId + userId, and the send
 * path additionally requires the applicationId to match.
 */
export const CONVERSATION_STATUSES = ["ACTIVE", "ARCHIVED", "DELETED"] as const;

export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

/**
 * Soft delete (excalidraw Chat API table: "Soft delete a conversation") is a
 * status transition, not a separate `deletedAt` field — no such field exists in
 * the frozen collection, and adding one would change the schema. A DELETED
 * conversation is invisible to every read path, including its messages.
 */
export const isReadableConversationStatus = (status: ConversationStatus): boolean => status !== "DELETED";

/**
 * The readable statuses as a list, for the Firestore `in` filter the Milestone
 * 30 conversation listing uses. Derived from the predicate above rather than
 * written out again, so the query and the rule cannot drift apart.
 */
export const READABLE_CONVERSATION_STATUSES: readonly ConversationStatus[] =
  CONVERSATION_STATUSES.filter(isReadableConversationStatus);

/**
 * Whether a new message may be added to a conversation.
 *
 * Stricter than `isReadableConversationStatus`: an ARCHIVED conversation stays
 * fully readable — it can be listed, opened, renamed and deleted — but it is
 * closed to new messages. Archiving is the owner's statement that the
 * conversation is finished, so continuing it would either contradict that or
 * silently reactivate it; neither is something the architecture asks for.
 */
export const isContinuableConversationStatus = (status: ConversationStatus): boolean => status === "ACTIVE";

export interface Conversation {
  conversationId: string;
  companyId: string;
  applicationId: string;
  userId: string;
  title: string;
  status: ConversationStatus;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}
