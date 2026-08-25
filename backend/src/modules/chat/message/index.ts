import { firestore } from "../../../infrastructure/firestore/client.js";
import { FirestoreMessageRepository } from "../../../infrastructure/firestore/repository/message.repository.js";
import { getGetConversationUseCase } from "../conversation/index.js";
import type { MessageRepository } from "./domain/repository/message.repository.js";
import { GetMessageUseCase } from "./usecase/get-message.usecase.js";
import { ListConversationMessagesUseCase } from "./usecase/list-conversation-messages.usecase.js";

let messageRepository: MessageRepository | undefined;

/**
 * Lazily-built composition root — same pattern as the sibling conversation
 * module, so Firestore is only touched when a request actually reaches it.
 */
export const getMessageRepository = (): MessageRepository => {
  messageRepository ??= new FirestoreMessageRepository(firestore);

  return messageRepository;
};

export const getListConversationMessagesUseCase = (): ListConversationMessagesUseCase =>
  new ListConversationMessagesUseCase(getGetConversationUseCase(), getMessageRepository());

export const getGetMessageUseCase = (): GetMessageUseCase =>
  new GetMessageUseCase(getGetConversationUseCase(), getMessageRepository());
