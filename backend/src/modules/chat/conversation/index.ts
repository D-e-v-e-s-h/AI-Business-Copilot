import { firestore } from "../../../infrastructure/firestore/client.js";
import { FirestoreConversationRepository } from "../../../infrastructure/firestore/repository/conversation.repository.js";
import type { ConversationRepository } from "./domain/repository/conversation.repository.js";
import { ArchiveConversationUseCase } from "./usecase/archive-conversation.usecase.js";
import { DeleteConversationUseCase } from "./usecase/delete-conversation.usecase.js";
import { GetConversationUseCase } from "./usecase/get-conversation.usecase.js";
import { ListConversationsUseCase } from "./usecase/list-conversations.usecase.js";
import { UpdateConversationUseCase } from "./usecase/update-conversation.usecase.js";

let conversationRepository: ConversationRepository | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so controllers can defer importing this file until a request actually
 * needs it — keeping Firestore wiring out of code paths that inject fakes
 * (tests always pass their own use case instances), matching the pattern used
 * by modules/analytics/index.ts and modules/integrations/index.ts.
 */
export const getConversationRepository = (): ConversationRepository => {
  conversationRepository ??= new FirestoreConversationRepository(firestore);

  return conversationRepository;
};

export const getListConversationsUseCase = (): ListConversationsUseCase =>
  new ListConversationsUseCase(getConversationRepository());

export const getGetConversationUseCase = (): GetConversationUseCase => new GetConversationUseCase(getConversationRepository());

export const getUpdateConversationUseCase = (): UpdateConversationUseCase =>
  new UpdateConversationUseCase(getGetConversationUseCase(), getConversationRepository());

export const getArchiveConversationUseCase = (): ArchiveConversationUseCase =>
  new ArchiveConversationUseCase(getGetConversationUseCase(), getConversationRepository());

export const getDeleteConversationUseCase = (): DeleteConversationUseCase =>
  new DeleteConversationUseCase(getGetConversationUseCase(), getConversationRepository());
