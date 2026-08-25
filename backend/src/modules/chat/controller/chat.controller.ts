import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import type { ApplicationIdParams } from "../dto/application-id.params.js";
import { toChatMessageResponse } from "../dto/chat-message.response.js";
import type { SendMessageRequest } from "../dto/send-message.request.js";
import type { SendChatMessageUseCase } from "../usecase/send-chat-message.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before this controller.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

// Pick<Class, "execute"> keeps this structurally typed, like the integrations
// controllers, so tests can inject a plain fake object instead of a real
// class instance backed by real infrastructure.
export const sendChatMessageController = (sendChatMessage?: Pick<SendChatMessageUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = sendChatMessage ?? (await import("../index.js")).getSendChatMessageUseCase();
    const params = request.validated.params as ApplicationIdParams;
    const body = request.validated.body as SendMessageRequest;
    const user = currentUser(request);

    const result = await useCase.execute({
      message: body.message,
      companyId: user.companyId,
      applicationId: params.applicationId,
      userId: user.userId,
      ...(body.conversationId === undefined ? {} : { conversationId: body.conversationId })
    });

    response.status(200).json({
      success: true,
      message: "Message sent successfully",
      data: toChatMessageResponse(result)
    });
  };
