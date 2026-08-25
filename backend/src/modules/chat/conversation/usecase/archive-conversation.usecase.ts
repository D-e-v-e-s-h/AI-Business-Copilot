import type { Conversation } from "../domain/entities/conversation.entity.js";
import type { ConversationOwner, ConversationRepository } from "../domain/repository/conversation.repository.js";
import type { GetConversationUseCase } from "./get-conversation.usecase.js";

/**
 * `PATCH /api/chat/conversations/:conversationId/archive`. Archiving is a
 * status change only — an archived conversation and its messages stay readable
 * (unlike a soft-deleted one), so this is idempotent by design: archiving an
 * already-archived conversation succeeds and changes nothing but `updatedAt`.
 */
export class ArchiveConversationUseCase {
  public constructor(
    private readonly getConversation: Pick<GetConversationUseCase, "execute">,
    private readonly conversationRepository: ConversationRepository
  ) {}

  public async execute(owner: ConversationOwner, conversationId: string): Promise<Conversation> {
    const conversation = await this.getConversation.execute(owner, conversationId);
    const archived: Conversation = { ...conversation, status: "ARCHIVED", updatedAt: new Date().toISOString() };

    await this.conversationRepository.save(archived);

    return archived;
  }
}
