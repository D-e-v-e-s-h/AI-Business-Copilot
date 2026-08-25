import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../../shared/middleware/auth.middleware.js";
import type { ConversationIdParams } from "../../conversation/dto/conversation-id.params.js";
import type { ListMessagesQuery } from "../dto/list-messages.query.js";
import type { MessageIdParams } from "../dto/message-id.params.js";
import { toMessageResponse } from "../dto/message.response.js";
import type { GetMessageUseCase } from "../usecase/get-message.usecase.js";
import type { ListConversationMessagesUseCase } from "../usecase/list-conversation-messages.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

const ownerOf = (request: Request): { companyId: string; userId: string } => {
  const user = currentUser(request);

  return { companyId: user.companyId, userId: user.userId };
};

export const listConversationMessagesController = (
  listConversationMessages?: Pick<ListConversationMessagesUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = listConversationMessages ?? (await import("../index.js")).getListConversationMessagesUseCase();
    const params = request.validated.params as ConversationIdParams;
    const query = request.validated.query as ListMessagesQuery;

    const result = await useCase.execute({
      ...ownerOf(request),
      conversationId: params.conversationId,
      page: query.page,
      limit: query.limit
    });

    response.status(200).json({
      success: true,
      message: "Messages fetched successfully",
      data: result.items.map(toMessageResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages }
    });
  };

export const getMessageController = (getMessage?: Pick<GetMessageUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getMessage ?? (await import("../index.js")).getGetMessageUseCase();
    const params = request.validated.params as MessageIdParams;

    const message = await useCase.execute(ownerOf(request), params.messageId);

    response.status(200).json({
      success: true,
      message: "Message fetched successfully",
      data: toMessageResponse(message)
    });
  };
