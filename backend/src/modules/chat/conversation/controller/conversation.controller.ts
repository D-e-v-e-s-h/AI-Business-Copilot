import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../../shared/middleware/auth.middleware.js";
import type { ConversationIdParams } from "../dto/conversation-id.params.js";
import { toConversationResponse } from "../dto/conversation.response.js";
import type { ListConversationsQuery } from "../dto/list-conversations.query.js";
import type { UpdateConversationRequest } from "../dto/update-conversation.request.js";
import type { ArchiveConversationUseCase } from "../usecase/archive-conversation.usecase.js";
import type { DeleteConversationUseCase } from "../usecase/delete-conversation.usecase.js";
import type { GetConversationUseCase } from "../usecase/get-conversation.usecase.js";
import type { ListConversationsUseCase } from "../usecase/list-conversations.usecase.js";
import type { UpdateConversationUseCase } from "../usecase/update-conversation.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

/** Ownership always comes from the JWT — never from the body, query, or route. */
const ownerOf = (request: Request): { companyId: string; userId: string } => {
  const user = currentUser(request);

  return { companyId: user.companyId, userId: user.userId };
};

export const listConversationsController = (listConversations?: Pick<ListConversationsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = listConversations ?? (await import("../index.js")).getListConversationsUseCase();
    const query = request.validated.query as ListConversationsQuery;
    const owner = ownerOf(request);

    const result = await useCase.execute({
      ...owner,
      applicationId: query.applicationId,
      page: query.page,
      limit: query.limit
    });

    response.status(200).json({
      success: true,
      message: "Conversations fetched successfully",
      data: result.items.map(toConversationResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages }
    });
  };

export const getConversationController = (getConversation?: Pick<GetConversationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getConversation ?? (await import("../index.js")).getGetConversationUseCase();
    const params = request.validated.params as ConversationIdParams;

    const conversation = await useCase.execute(ownerOf(request), params.conversationId);

    response.status(200).json({
      success: true,
      message: "Conversation fetched successfully",
      data: toConversationResponse(conversation)
    });
  };

export const updateConversationController = (updateConversation?: Pick<UpdateConversationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = updateConversation ?? (await import("../index.js")).getUpdateConversationUseCase();
    const params = request.validated.params as ConversationIdParams;
    const body = request.validated.body as UpdateConversationRequest;

    const conversation = await useCase.execute({
      owner: ownerOf(request),
      conversationId: params.conversationId,
      title: body.title
    });

    response.status(200).json({
      success: true,
      message: "Conversation updated successfully",
      data: toConversationResponse(conversation)
    });
  };

export const archiveConversationController = (archiveConversation?: Pick<ArchiveConversationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = archiveConversation ?? (await import("../index.js")).getArchiveConversationUseCase();
    const params = request.validated.params as ConversationIdParams;

    const conversation = await useCase.execute(ownerOf(request), params.conversationId);

    response.status(200).json({
      success: true,
      message: "Conversation archived successfully",
      data: toConversationResponse(conversation)
    });
  };

export const deleteConversationController = (deleteConversation?: Pick<DeleteConversationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = deleteConversation ?? (await import("../index.js")).getDeleteConversationUseCase();
    const params = request.validated.params as ConversationIdParams;

    const conversation = await useCase.execute(ownerOf(request), params.conversationId);

    response.status(200).json({
      success: true,
      message: "Conversation deleted successfully",
      data: toConversationResponse(conversation)
    });
  };
