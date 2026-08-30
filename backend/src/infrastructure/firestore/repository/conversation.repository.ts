import type { Conversation } from "../../../modules/chat/conversation/domain/entities/conversation.entity.js";
import {
  isReadableConversationStatus,
  READABLE_CONVERSATION_STATUSES
} from "../../../modules/chat/conversation/domain/entities/conversation.entity.js";
import type {
  ConversationOwner,
  ConversationRepository,
  ListConversationsFilter,
  ListConversationsResult
} from "../../../modules/chat/conversation/domain/repository/conversation.repository.js";

const CONVERSATIONS_COLLECTION = "conversations";

export interface ConversationFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface ConversationFirestoreQuerySnapshot {
  docs: ReadonlyArray<ConversationFirestoreDocumentSnapshot>;
}

export interface ConversationFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  /** Milestone 35 — writes only the named fields, leaving the rest of the document alone. */
  update(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<ConversationFirestoreDocumentSnapshot>;
}

export interface ConversationFirestoreAggregateQuery {
  get(): Promise<{ data(): { count: number } }>;
}

export interface ConversationFirestoreQuery {
  where(field: string, op: "==" | "in", value: unknown): ConversationFirestoreQuery;
  orderBy(field: string, direction: "asc" | "desc"): ConversationFirestoreQuery;
  offset(count: number): ConversationFirestoreQuery;
  limit(count: number): ConversationFirestoreQuery;
  count(): ConversationFirestoreAggregateQuery;
  get(): Promise<ConversationFirestoreQuerySnapshot>;
}

export interface ConversationFirestoreCollection extends ConversationFirestoreQuery {
  doc(id: string): ConversationFirestoreDocumentRef;
}

export interface ConversationFirestoreClient {
  collection(name: string): ConversationFirestoreCollection;
}

/**
 * Firestore-backed ConversationRepository over the frozen `conversations`
 * collection. Follows the established pattern of the other repositories in this
 * directory: a narrow structural client interface (only `"=="` is needed here),
 * with sorting and pagination done in memory for the expected number of
 * conversations per user — the same trade-off FirestoreAnalyticsRepository and
 * FirestoreIntegrationRepository already make.
 *
 * Ownership (companyId + userId) and the soft-delete exclusion are applied
 * here, not only in the use cases, so no read path can accidentally return
 * another user's or a deleted conversation.
 */
export class FirestoreConversationRepository implements ConversationRepository {
  public constructor(private readonly firestoreClient: ConversationFirestoreClient) {}

  public async save(conversation: Conversation): Promise<void> {
    await this.firestoreClient.collection(CONVERSATIONS_COLLECTION).doc(conversation.conversationId).set({ ...conversation });
  }

  /**
   * `update`, not `set`: a chat turn must not write back fields it read before
   * the workflow ran. Firestore rejects an update to a missing document, which
   * is the behaviour wanted here — the caller has already resolved the
   * conversation, so a missing one is a real fault rather than something to
   * silently recreate.
   */
  public async touch(conversationId: string, lastMessageAt: string): Promise<void> {
    await this.firestoreClient
      .collection(CONVERSATIONS_COLLECTION)
      .doc(conversationId)
      .update({ lastMessageAt, updatedAt: lastMessageAt });
  }

  public async findById(owner: ConversationOwner, conversationId: string): Promise<Conversation | null> {
    const snapshot = await this.firestoreClient.collection(CONVERSATIONS_COLLECTION).doc(conversationId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    if (!data || data.companyId !== owner.companyId || data.userId !== owner.userId) {
      return null;
    }

    const conversation = this.toEntity(data);

    return isReadableConversationStatus(conversation.status) ? conversation : null;
  }

  /**
   * Milestone 30. The soft-delete exclusion is now a Firestore `in` filter
   * rather than an in-memory one.
   *
   * `in` and not `!=`: an inequality on `status` would force `status` to be the
   * first `orderBy`, which makes the frozen "sorted using lastMessageAt"
   * ordering unexpressible. `in` is an equality-class filter, so it composes
   * with the ordering and sits in the index ahead of it.
   *
   * The tie-break is `conversationId` **ascending** after `lastMessageAt`
   * descending (decision D5) — the one mixed-direction ordering in the
   * codebase, which is why it is named explicitly here and declared explicitly
   * in `firestore.indexes.json` rather than riding on the implicit `__name__`
   * key, whose direction would follow `lastMessageAt`.
   */
  public async listByOwner(owner: ConversationOwner, filter: ListConversationsFilter): Promise<ListConversationsResult> {
    const scoped = this.firestoreClient
      .collection(CONVERSATIONS_COLLECTION)
      .where("companyId", "==", owner.companyId)
      .where("userId", "==", owner.userId)
      .where("applicationId", "==", filter.applicationId)
      .where("status", "in", READABLE_CONVERSATION_STATUSES);

    const total = (await scoped.count().get()).data().count;
    const snapshot = await scoped
      .orderBy("lastMessageAt", "desc")
      .orderBy("conversationId", "asc")
      .offset((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .get();

    const entities = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    return { items: entities, total };
  }

  private toEntity(data: Record<string, unknown>): Conversation {
    return data as unknown as Conversation;
  }
}
