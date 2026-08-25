import { AppError } from "../../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../../shared/errors/error-codes.js";
import type { Conversation } from "../domain/entities/conversation.entity.js";
import type { ConversationOwner, ConversationRepository } from "../domain/repository/conversation.repository.js";

/**
 * `GET /api/chat/conversations/:conversationId`.
 *
 * Missing, owned by someone else, and soft-deleted all produce the same 404, so
 * a caller cannot use the status code to discover that a conversation exists.
 * Every other conversation use case resolves through this one, which keeps the
 * ownership rule in exactly one place.
 */
export class GetConversationUseCase {
  public constructor(private readonly conversationRepository: ConversationRepository) {}

  public async execute(owner: ConversationOwner, conversationId: string): Promise<Conversation> {
    const conversation = await this.conversationRepository.findById(owner, conversationId);

    if (!conversation) {
      throw new AppError("Conversation not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return conversation;
  }
}
