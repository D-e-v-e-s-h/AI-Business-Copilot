import type { Conversation } from "../../src/modules/chat/conversation/domain/entities/conversation.entity.js";
import { isReadableConversationStatus } from "../../src/modules/chat/conversation/domain/entities/conversation.entity.js";
import type {
  ConversationOwner,
  ConversationRepository,
  ListConversationsFilter,
  ListConversationsResult
} from "../../src/modules/chat/conversation/domain/repository/conversation.repository.js";
import type { Message } from "../../src/modules/chat/message/domain/entities/message.entity.js";
import type {
  ListMessagesFilter,
  ListMessagesResult,
  MessageOwner,
  MessageRepository
} from "../../src/modules/chat/message/domain/repository/message.repository.js";
import { compareMessagesChronologically } from "../../src/modules/chat/message/domain/services/message-order.service.js";

/**
 * In-memory ConversationRepository/MessageRepository for use-case tests.
 *
 * These implement the same contract the Firestore repositories do — ownership
 * scoping, soft-delete exclusion, chronological ordering — so a use-case test
 * exercises the real rules rather than a permissive stub. The Firestore
 * implementations are tested separately against FakeFirestore, and the
 * integration tests run the real repositories end to end.
 */

export const aConversation = (overrides: Partial<Conversation> = {}): Conversation => ({
  conversationId: "conv-1",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1",
  title: "Existing conversation",
  status: "ACTIVE",
  lastMessageAt: "2026-08-20T10:00:00.000Z",
  createdAt: "2026-08-20T09:00:00.000Z",
  updatedAt: "2026-08-20T10:00:00.000Z",
  ...overrides
});

export const aMessage = (overrides: Partial<Message> = {}): Message => ({
  messageId: "msg-1",
  conversationId: "conv-1",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1",
  senderType: "USER",
  content: "Which products are low in stock?",
  contentType: "TEXT",
  status: "COMPLETED",
  toolsUsed: [],
  metadata: {},
  createdAt: "2026-08-20T10:00:00.000Z",
  ...overrides
});

export class InMemoryConversationRepository implements ConversationRepository {
  private readonly store = new Map<string, Conversation>();

  public constructor(seed: Conversation[] = []) {
    for (const conversation of seed) {
      this.store.set(conversation.conversationId, { ...conversation });
    }
  }

  /**
   * Milestone 35. Mirrors the Firestore adapter: it writes exactly two fields
   * and rejects a conversation that is not there, so a use-case test sees the
   * same narrow-write behaviour the real repository has.
   */
  public async touch(conversationId: string, lastMessageAt: string): Promise<void> {
    const existing = this.store.get(conversationId);

    if (!existing) {
      throw new Error(`Conversation ${conversationId} does not exist.`);
    }

    this.store.set(conversationId, { ...existing, lastMessageAt, updatedAt: lastMessageAt });
  }

  public async save(conversation: Conversation): Promise<void> {
    this.store.set(conversation.conversationId, { ...conversation });
  }

  public async findById(owner: ConversationOwner, conversationId: string): Promise<Conversation | null> {
    const conversation = this.store.get(conversationId);

    if (!conversation || conversation.companyId !== owner.companyId || conversation.userId !== owner.userId) {
      return null;
    }

    return isReadableConversationStatus(conversation.status) ? { ...conversation } : null;
  }

  public async listByOwner(owner: ConversationOwner, filter: ListConversationsFilter): Promise<ListConversationsResult> {
    const items = [...this.store.values()]
      .filter(
        (conversation) =>
          conversation.companyId === owner.companyId &&
          conversation.userId === owner.userId &&
          conversation.applicationId === filter.applicationId &&
          isReadableConversationStatus(conversation.status)
      )
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt) || a.conversationId.localeCompare(b.conversationId));

    const start = (filter.page - 1) * filter.limit;

    return { items: items.slice(start, start + filter.limit).map((item) => ({ ...item })), total: items.length };
  }

  /** Everything stored, in insertion order — for asserting persisted state. */
  public all(): Conversation[] {
    return [...this.store.values()].map((conversation) => ({ ...conversation }));
  }
}

export class InMemoryMessageRepository implements MessageRepository {
  private readonly store: Message[] = [];

  public constructor(seed: Message[] = []) {
    this.store.push(...seed.map((message) => ({ ...message })));
  }

  public async save(message: Message): Promise<void> {
    this.store.push({ ...message });
  }

  public async findById(owner: MessageOwner, messageId: string): Promise<Message | null> {
    const message = this.store.find((candidate) => candidate.messageId === messageId);

    if (!message || message.companyId !== owner.companyId || message.userId !== owner.userId) {
      return null;
    }

    return { ...message };
  }

  public async listByConversation(
    owner: MessageOwner,
    conversationId: string,
    filter: ListMessagesFilter
  ): Promise<ListMessagesResult> {
    const items = this.ofConversation(owner, conversationId);
    const start = (filter.page - 1) * filter.limit;

    return { items: items.slice(start, start + filter.limit), total: items.length };
  }

  public async listRecentByConversation(owner: MessageOwner, conversationId: string, limit: number): Promise<Message[]> {
    const items = this.ofConversation(owner, conversationId);

    return limit >= items.length ? items : items.slice(items.length - limit);
  }

  /** Everything stored, in insertion order — for asserting persisted state. */
  public all(): Message[] {
    return this.store.map((message) => ({ ...message }));
  }

  private ofConversation(owner: MessageOwner, conversationId: string): Message[] {
    return this.store
      .filter(
        (message) =>
          message.conversationId === conversationId &&
          message.companyId === owner.companyId &&
          message.userId === owner.userId
      )
      .map((message) => ({ ...message }))
      .sort(compareMessagesChronologically);
  }
}
