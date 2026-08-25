import { AppError } from "../../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../../shared/errors/error-codes.js";
import type { GetConversationUseCase } from "../../conversation/usecase/get-conversation.usecase.js";
import type { Message } from "../domain/entities/message.entity.js";
import type { MessageOwner, MessageRepository } from "../domain/repository/message.repository.js";

const notFound = (): AppError => new AppError("Message not found.", 404, ERROR_CODES.NOT_FOUND);

/**
 * `GET /api/chat/messages/:messageId`.
 *
 * Two checks, not one: the message must belong to the caller, *and* its
 * conversation must still be readable. Without the second check a message of a
 * soft-deleted conversation would remain individually addressable, which would
 * make the soft delete cosmetic.
 */
export class GetMessageUseCase {
  public constructor(
    private readonly getConversation: Pick<GetConversationUseCase, "execute">,
    private readonly messageRepository: MessageRepository
  ) {}

  public async execute(owner: MessageOwner, messageId: string): Promise<Message> {
    const message = await this.messageRepository.findById(owner, messageId);

    if (!message) {
      throw notFound();
    }

    try {
      await this.getConversation.execute(owner, message.conversationId);
    } catch {
      // Rethrown as the message-level 404 so "its conversation was deleted" and
      // "no such message" are indistinguishable to the caller.
      throw notFound();
    }

    return message;
  }
}
