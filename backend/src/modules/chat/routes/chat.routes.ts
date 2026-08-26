import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { observeNotificationRecipient } from "../../../shared/middleware/observe-recipient.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import { conversationRoutes } from "../conversation/routes/conversation.routes.js";
import { messageRoutes } from "../message/routes/message.routes.js";
import { sendChatMessageController } from "../controller/chat.controller.js";
import { applicationIdParamsSchema } from "../dto/application-id.params.js";
import { sendMessageRequestSchema } from "../dto/send-message.request.js";

/**
 * Route → Controller → Use Case → Domain/Repository Interface → Infrastructure.
 * JWT authentication → RBAC authorization → Zod validation → controller, per
 * PROJECT_CONTEXT.md Chapter 7 "Middleware Order".
 *
 * Together with the conversation and message sub-routers this now implements
 * Architecture_Design.excalidraw's frozen Chat API table in full: the send-message
 * row here, the five conversation rows and the two message rows in the
 * submodules. `authenticateJwt()` is applied once, at this level, and inherited
 * by both sub-routers.
 */
export const chatRoutes = Router();

chatRoutes.use(authenticateJwt());
// Milestone 25 — "Users are recorded when they make an authenticated request"
// (Architecture_Design.excalidraw, notification_recipients). Registered with
// .use() straight after authentication so it sees only verified identities, and
// ahead of the routes because it neither awaits nor can fail them.
chatRoutes.use(observeNotificationRecipient());

chatRoutes.post(
  "/applications/:applicationId/messages",
  requirePermission("chat:conversation:create"),
  validateRequest({ params: applicationIdParamsSchema, body: sendMessageRequestSchema }),
  sendChatMessageController()
);

chatRoutes.use(conversationRoutes);
chatRoutes.use(messageRoutes);
