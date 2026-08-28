import type { Message } from "../../../modules/chat/message/domain/entities/message.entity.js";
import type {
  ListMessagesFilter,
  ListMessagesResult,
  MessageOwner,
  MessageRepository
} from "../../../modules/chat/message/domain/repository/message.repository.js";

const MESSAGES_COLLECTION = "messages";

export interface MessageFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface MessageFirestoreQuerySnapshot {
  docs: ReadonlyArray<MessageFirestoreDocumentSnapshot>;
}

export interface MessageFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<MessageFirestoreDocumentSnapshot>;
}

export interface MessageFirestoreAggregateQuery {
  get(): Promise<{ data(): { count: number } }>;
}

export interface MessageFirestoreQuery {
  where(field: string, op: "==", value: unknown): MessageFirestoreQuery;
  orderBy(field: string, direction: "asc" | "desc"): MessageFirestoreQuery;
  offset(count: number): MessageFirestoreQuery;
  limit(count: number): MessageFirestoreQuery;
  count(): MessageFirestoreAggregateQuery;
  get(): Promise<MessageFirestoreQuerySnapshot>;
}

export interface MessageFirestoreCollection extends MessageFirestoreQuery {
  doc(id: string): MessageFirestoreDocumentRef;
}

export interface MessageFirestoreClient {
  collection(name: string): MessageFirestoreCollection;
}

/**
 * Firestore-backed MessageRepository over the frozen top-level `messages`
 * collection (the excalidraw lists `messages` as its own collection alongside
 * `conversations`, not as a subcollection, and every message carries its own
 * `conversationId`). Same narrow-structural-client + in-memory sort/paginate
 * pattern as the other repositories here.
 *
 * Every query is scoped by companyId + userId as well as conversationId, so
 * ownership holds even if a caller ever passed a conversationId it does not own.
 */
export class FirestoreMessageRepository implements MessageRepository {
  public constructor(private readonly firestoreClient: MessageFirestoreClient) {}

  public async save(message: Message): Promise<void> {
    await this.firestoreClient.collection(MESSAGES_COLLECTION).doc(message.messageId).set({ ...message });
  }

  public async findById(owner: MessageOwner, messageId: string): Promise<Message | null> {
    const snapshot = await this.firestoreClient.collection(MESSAGES_COLLECTION).doc(messageId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    if (!data || data.companyId !== owner.companyId || data.userId !== owner.userId) {
      return null;
    }

    return this.toEntity(data);
  }

  /**
   * Milestone 30. Chronological, ordered and paginated by Firestore.
   *
   * `messageId` still breaks ties: it is the document id, and Firestore appends
   * `__name__` as an implicit final sort key in the direction of the last
   * explicit `orderBy` — ascending here, which is exactly what
   * `compareMessagesChronologically` did.
   */
  public async listByConversation(
    owner: MessageOwner,
    conversationId: string,
    filter: ListMessagesFilter
  ): Promise<ListMessagesResult> {
    const scoped = this.scopedQuery(owner, conversationId);

    const total = (await scoped.count().get()).data().count;
    const snapshot = await scoped
      .orderBy("createdAt", "asc")
      .offset((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .get();

    return { items: this.toEntities(snapshot), total };
  }

  /**
   * Milestone 30. The newest `limit` messages, fetched descending so Firestore
   * returns only those documents, then reversed — conversation context must
   * reach the model in the order it was said.
   *
   * Before this, the whole conversation was read to take its tail, which is the
   * read that grew with every turn of a long chat.
   */
  public async listRecentByConversation(owner: MessageOwner, conversationId: string, limit: number): Promise<Message[]> {
    const snapshot = await this.scopedQuery(owner, conversationId).orderBy("createdAt", "desc").limit(limit).get();

    return this.toEntities(snapshot).reverse();
  }

  /** The ownership-scoped query every conversation read starts from. */
  private scopedQuery(owner: MessageOwner, conversationId: string): MessageFirestoreQuery {
    return this.firestoreClient
      .collection(MESSAGES_COLLECTION)
      .where("conversationId", "==", conversationId)
      .where("companyId", "==", owner.companyId)
      .where("userId", "==", owner.userId);
  }

  private toEntities(snapshot: MessageFirestoreQuerySnapshot): Message[] {
    return snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));
  }

  private toEntity(data: Record<string, unknown>): Message {
    return data as unknown as Message;
  }
}
