import { getRunAiWorkflowUseCase } from "../ai/graph/index.js";
import { getGetIntegrationUseCase } from "../integrations/index.js";
import { getConversationRepository } from "./conversation/index.js";
import { getMessageRepository } from "./message/index.js";
import { SendChatMessageUseCase } from "./usecase/send-chat-message.usecase.js";

/**
 * Lazily-built composition root, deliberately not constructed at module
 * import time so consumers can defer importing this file until actually
 * needed — keeps env/OpenAI/Firestore wiring out of code paths that inject
 * fakes (tests always pass their own use case instances), matching the
 * pattern used by modules/ai/graph/index.ts and modules/integrations/index.ts.
 */
export const getSendChatMessageUseCase = (): SendChatMessageUseCase =>
  new SendChatMessageUseCase(
    getGetIntegrationUseCase(),
    getRunAiWorkflowUseCase(),
    getConversationRepository(),
    getMessageRepository()
  );
