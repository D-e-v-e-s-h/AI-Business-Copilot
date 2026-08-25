import type { Conversation } from "../domain/entities/conversation.entity.js";
import type { ConversationOwner, ConversationRepository } from "../domain/repository/conversation.repository.js";
import type { GetConversationUseCase } from "./get-conversation.usecase.js";

export type UpdateConversationInput = {
  owner: ConversationOwner;
  conversationId: string;
  title: string;
};

/**
 * `PATCH /api/chat/conversations/:conversationId` — "Update conversation (e.g.,
 * title)". Only the title changes; `lastMessageAt` deliberately does not, since
 * renaming a conversation is not conversation activity and must not reorder the
 * list.
 */
export class UpdateConversationUseCase {
  public constructor(
    private readonly getConversation: Pick<GetConversationUseCase, "execute">,
    private readonly conversationRepository: ConversationRepository
  ) {}

  public async execute(input: UpdateConversationInput): Promise<Conversation> {
    const conversation = await this.getConversation.execute(input.owner, input.conversationId);
    const updated: Conversation = { ...conversation, title: input.title, updatedAt: new Date().toISOString() };

    await this.conversationRepository.save(updated);

    return updated;
  }
}
