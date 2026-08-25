import type { GetConversationUseCase } from "../../conversation/usecase/get-conversation.usecase.js";
import type { Message } from "../domain/entities/message.entity.js";
import type { MessageRepository } from "../domain/repository/message.repository.js";

export type ListConversationMessagesInput = {
  companyId: string;
  userId: string;
  conversationId: string;
  page: number;
  limit: number;
};

export type ListConversationMessagesResult = {
  items: Message[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * `GET /api/chat/conversations/:conversationId/messages`.
 *
 * Ownership is resolved through GetConversationUseCase first, so a conversation
 * that is missing, owned by another user, or soft-deleted produces a 404 before
 * any message is read — that is what makes a deleted conversation's messages
 * unreachable without touching the message documents themselves.
 */
export class ListConversationMessagesUseCase {
  public constructor(
    private readonly getConversation: Pick<GetConversationUseCase, "execute">,
    private readonly messageRepository: MessageRepository
  ) {}

  public async execute(input: ListConversationMessagesInput): Promise<ListConversationMessagesResult> {
    const owner = { companyId: input.companyId, userId: input.userId };

    await this.getConversation.execute(owner, input.conversationId);

    const { items, total } = await this.messageRepository.listByConversation(owner, input.conversationId, {
      page: input.page,
      limit: input.limit
    });

    return {
      items,
      total,
      page: input.page,
      limit: input.limit,
      totalPages: Math.ceil(total / input.limit)
    };
  }
}
