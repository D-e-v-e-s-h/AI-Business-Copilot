import { Router } from "express";

import { requirePermission } from "../../../../shared/middleware/authorize.middleware.js";
import { validateRequest } from "../../../../shared/middleware/validation.middleware.js";
import {
  archiveConversationController,
  deleteConversationController,
  getConversationController,
  listConversationsController,
  updateConversationController
} from "../controller/conversation.controller.js";
import { conversationIdParamsSchema } from "../dto/conversation-id.params.js";
import { listConversationsQuerySchema } from "../dto/list-conversations.query.js";
import { updateConversationRequestSchema } from "../dto/update-conversation.request.js";

/**
 * The conversation rows of Architecture_Design.excalidraw's frozen Chat API
 * table, mounted under `/api/chat` by the parent chat router — which already
 * applies `authenticateJwt()`, so these routes only add RBAC and validation
 * (Chapter 7 "Middleware Order": authentication -> authorization -> validation
 * -> controller).
 *
 * Permissions come from the frozen matrix, which defines exactly four chat
 * permissions: reads use `chat:conversation:view`, the two PATCH routes use
 * `chat:conversation:update`, and the soft delete uses
 * `chat:conversation:delete`.
 */
export const conversationRoutes = Router();

conversationRoutes.get(
  "/conversations",
  requirePermission("chat:conversation:view"),
  validateRequest({ query: listConversationsQuerySchema }),
  listConversationsController()
);

conversationRoutes.get(
  "/conversations/:conversationId",
  requirePermission("chat:conversation:view"),
  validateRequest({ params: conversationIdParamsSchema }),
  getConversationController()
);

conversationRoutes.patch(
  "/conversations/:conversationId/archive",
  requirePermission("chat:conversation:update"),
  validateRequest({ params: conversationIdParamsSchema }),
  archiveConversationController()
);

conversationRoutes.patch(
  "/conversations/:conversationId",
  requirePermission("chat:conversation:update"),
  validateRequest({ params: conversationIdParamsSchema, body: updateConversationRequestSchema }),
  updateConversationController()
);

conversationRoutes.delete(
  "/conversations/:conversationId",
  requirePermission("chat:conversation:delete"),
  validateRequest({ params: conversationIdParamsSchema }),
  deleteConversationController()
);
