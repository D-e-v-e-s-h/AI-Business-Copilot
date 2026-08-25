import type { Message } from "../../../modules/chat/message/domain/entities/message.entity.js";
import type {
  ListMessagesFilter,
  ListMessagesResult,
  MessageOwner,
  MessageRepository
} from "../../../modules/chat/message/domain/repository/message.repository.js";
import { compareMessagesChronologically } from "../../../modules/chat/message/domain/services/message-order.service.js";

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

export interface MessageFirestoreQuery {
  where(field: string, op: "==", value: unknown): MessageFirestoreQuery;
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

  public async listByConversation(
    owner: MessageOwner,
    conversationId: string,
    filter: ListMessagesFilter
  ): Promise<ListMessagesResult> {
    const entities = await this.readConversation(owner, conversationId);
    const total = entities.length;
    const start = (filter.page - 1) * filter.limit;

    return { items: entities.slice(start, start + filter.limit), total };
  }

  public async listRecentByConversation(owner: MessageOwner, conversationId: string, limit: number): Promise<Message[]> {
    const entities = await this.readConversation(owner, conversationId);

    // The newest `limit`, still oldest-first: conversation context must reach
    // the model in the order it was said.
    return limit >= entities.length ? entities : entities.slice(entities.length - limit);
  }

  /** All of a conversation's messages, ownership-scoped, in chronological order. */
  private async readConversation(owner: MessageOwner, conversationId: string): Promise<Message[]> {
    const snapshot = await this.firestoreClient
      .collection(MESSAGES_COLLECTION)
      .where("conversationId", "==", conversationId)
      .where("companyId", "==", owner.companyId)
      .where("userId", "==", owner.userId)
      .get();

    return snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data))
      .sort(compareMessagesChronologically);
  }

  private toEntity(data: Record<string, unknown>): Message {
    return data as unknown as Message;
  }
}
