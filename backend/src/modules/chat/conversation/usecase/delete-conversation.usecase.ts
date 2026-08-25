import type { Conversation } from "../domain/entities/conversation.entity.js";
import type { ConversationOwner, ConversationRepository } from "../domain/repository/conversation.repository.js";
import type { GetConversationUseCase } from "./get-conversation.usecase.js";

/**
 * `DELETE /api/chat/conversations/:conversationId` — "Soft delete a
 * conversation". The document and its messages stay in Firestore (Chapter 4:
 * Firestore is the permanent source of truth); the status transition is what
 * removes it from every read path, including its messages. Deleting an
 * already-deleted conversation is a 404, since the repository will not return
 * it.
 */
export class DeleteConversationUseCase {
  public constructor(
    private readonly getConversation: Pick<GetConversationUseCase, "execute">,
    private readonly conversationRepository: ConversationRepository
  ) {}

  public async execute(owner: ConversationOwner, conversationId: string): Promise<Conversation> {
    const conversation = await this.getConversation.execute(owner, conversationId);
    const deleted: Conversation = { ...conversation, status: "DELETED", updatedAt: new Date().toISOString() };

    await this.conversationRepository.save(deleted);

    return deleted;
  }
}
