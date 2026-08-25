import type { Conversation } from "../../../modules/chat/conversation/domain/entities/conversation.entity.js";
import { isReadableConversationStatus } from "../../../modules/chat/conversation/domain/entities/conversation.entity.js";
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
  get(): Promise<ConversationFirestoreDocumentSnapshot>;
}

export interface ConversationFirestoreQuery {
  where(field: string, op: "==", value: unknown): ConversationFirestoreQuery;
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

  public async listByOwner(owner: ConversationOwner, filter: ListConversationsFilter): Promise<ListConversationsResult> {
    const snapshot = await this.firestoreClient
      .collection(CONVERSATIONS_COLLECTION)
      .where("companyId", "==", owner.companyId)
      .where("userId", "==", owner.userId)
      .where("applicationId", "==", filter.applicationId)
      .get();

    const entities = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data))
      .filter((conversation) => isReadableConversationStatus(conversation.status));

    // Excalidraw: "Conversations are sorted using lastMessageAt" — most recent
    // activity first, matching the file's own pagination example
    // (`sortBy=updatedAt&sortOrder=desc`). conversationId breaks ties so a page
    // boundary is stable.
    entities.sort(
      (a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt) || a.conversationId.localeCompare(b.conversationId)
    );

    const total = entities.length;
    const start = (filter.page - 1) * filter.limit;

    return { items: entities.slice(start, start + filter.limit), total };
  }

  private toEntity(data: Record<string, unknown>): Conversation {
    return data as unknown as Conversation;
  }
}
