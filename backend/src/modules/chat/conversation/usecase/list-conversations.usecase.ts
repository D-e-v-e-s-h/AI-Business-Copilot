import type { Conversation } from "../domain/entities/conversation.entity.js";
import type { ConversationRepository } from "../domain/repository/conversation.repository.js";

export type ListConversationsInput = {
  companyId: string;
  userId: string;
  applicationId: string;
  page: number;
  limit: number;
};

export type ListConversationsUseCaseResult = {
  items: Conversation[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * `GET /api/chat/conversations?applicationId=`. Scoped to the calling user
 * within one application — not to the whole company, since conversations are
 * user-owned, and not across applications, since a conversation belongs to
 * exactly one. Soft-deleted conversations are excluded by the repository.
 */
export class ListConversationsUseCase {
  public constructor(private readonly conversationRepository: ConversationRepository) {}

  public async execute(input: ListConversationsInput): Promise<ListConversationsUseCaseResult> {
    const { items, total } = await this.conversationRepository.listByOwner(
      { companyId: input.companyId, userId: input.userId },
      { applicationId: input.applicationId, page: input.page, limit: input.limit }
    );

    return {
      items,
      total,
      page: input.page,
      limit: input.limit,
      totalPages: Math.ceil(total / input.limit)
    };
  }
}
