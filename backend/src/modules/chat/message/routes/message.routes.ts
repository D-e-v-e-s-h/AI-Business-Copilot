import { Router } from "express";

import { requirePermission } from "../../../../shared/middleware/authorize.middleware.js";
import { validateRequest } from "../../../../shared/middleware/validation.middleware.js";
import { conversationIdParamsSchema } from "../../conversation/dto/conversation-id.params.js";
import { getMessageController, listConversationMessagesController } from "../controller/message.controller.js";
import { listMessagesQuerySchema } from "../dto/list-messages.query.js";
import { messageIdParamsSchema } from "../dto/message-id.params.js";

/**
 * The two message rows of Architecture_Design.excalidraw's frozen Chat API
 * table. Mounted under `/api/chat` by the parent chat router, which already
 * applies `authenticateJwt()`. Both are reads, so both use the frozen
 * `chat:conversation:view` permission — the matrix defines no separate message
 * permission.
 */
export const messageRoutes = Router();

messageRoutes.get(
  "/conversations/:conversationId/messages",
  requirePermission("chat:conversation:view"),
  validateRequest({ params: conversationIdParamsSchema, query: listMessagesQuerySchema }),
  listConversationMessagesController()
);

messageRoutes.get(
  "/messages/:messageId",
  requirePermission("chat:conversation:view"),
  validateRequest({ params: messageIdParamsSchema }),
  getMessageController()
);
