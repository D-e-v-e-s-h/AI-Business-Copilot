import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import { sendChatMessageController } from "../controller/chat.controller.js";
import { applicationIdParamsSchema } from "../dto/application-id.params.js";
import { sendMessageRequestSchema } from "../dto/send-message.request.js";

/**
 * Route → Controller → Use Case → Domain/Repository Interface → Infrastructure.
 * JWT authentication → RBAC authorization → Zod validation → controller, per
 * PROJECT_CONTEXT.md Chapter 7 "Middleware Order". Matches Architecture_Design.
 * excalidraw's frozen REST API table: "POST /api/chat/applications/:applicationId/
 * messages — Send a message". Conversation/message CRUD routes are out of scope
 * for this milestone (no Conversation/Message module exists yet).
 */
export const chatRoutes = Router();

chatRoutes.use(authenticateJwt());

chatRoutes.post(
  "/applications/:applicationId/messages",
  requirePermission("chat:conversation:create"),
  validateRequest({ params: applicationIdParamsSchema, body: sendMessageRequestSchema }),
  sendChatMessageController()
);
