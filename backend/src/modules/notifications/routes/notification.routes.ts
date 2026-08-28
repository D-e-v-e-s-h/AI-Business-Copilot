import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { observeNotificationRecipient } from "../../../shared/middleware/observe-recipient.middleware.js";
import { postAuthRateLimit } from "../../../shared/middleware/rateLimit.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import {
  deleteAllNotificationsController,
  deleteNotificationController,
  getNotificationController,
  listNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController
} from "../controller/notification.controller.js";
import { listNotificationsQuerySchema } from "../dto/list-notifications.query.js";
import { noQueryParametersSchema } from "../dto/no-query-parameters.query.js";
import { notificationIdParamsSchema } from "../dto/notification-id.params.js";

/**
 * JWT authentication → RBAC authorization → Zod validation → controller, per
 * PROJECT_CONTEXT.md Chapter 7 "Middleware Order". Matches Architecture_Design.
 * excalidraw's frozen "NOTIFICATION APIs" table exactly — six rows, no more.
 *
 * There is deliberately no create endpoint: the trigger table (labelled
 * "Internal (Not Exposed)", like the Report Settings and Activity Log trigger
 * tables) shows notifications being created by business operations, so they are
 * written only through the internal `Notifier` port.
 *
 * The three frozen notification permissions map one-to-one onto the row kinds,
 * and the frozen matrix grants all three to every role — so authorization here
 * is about *which operation*, while *whose notifications* is enforced by
 * ownership from the token on every path.
 */
export const notificationRoutes = Router();

notificationRoutes.use(authenticateJwt());
// Milestone 29 — Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   … → JWT Auth → Post-auth Rate Limit → Authorization → Validation.
// Immediately after authentication, which is the first point a verified
// companyId/userId exists, and ahead of everything that costs anything: a shed
// request never reaches requirePermission's Firestore/Redis lookup, never
// touches the recipient directory and never reaches a controller.
notificationRoutes.use(postAuthRateLimit());
// Milestone 25 — "Users are recorded when they make an authenticated request"
// (Architecture_Design.excalidraw, notification_recipients). Registered with
// .use() straight after authentication so it sees only verified identities, and
// ahead of the routes because it neither awaits nor can fail them.
notificationRoutes.use(observeNotificationRecipient());

notificationRoutes.get(
  "/",
  requirePermission("notification:view"),
  validateRequest({ query: listNotificationsQuerySchema }),
  listNotificationsController()
);

// Registered before "/:notificationId/read" for readability. The two cannot
// actually collide — "/read-all" is one path segment and "/:notificationId/read"
// is two — but ordering the literal first makes that independent of Express's
// matching rules.
notificationRoutes.patch(
  "/read-all",
  requirePermission("notification:update"),
  validateRequest({ query: noQueryParametersSchema }),
  markAllNotificationsReadController()
);

notificationRoutes.patch(
  "/:notificationId/read",
  requirePermission("notification:update"),
  validateRequest({ params: notificationIdParamsSchema }),
  markNotificationReadController()
);

notificationRoutes.delete(
  "/",
  requirePermission("notification:delete"),
  validateRequest({ query: noQueryParametersSchema }),
  deleteAllNotificationsController()
);

notificationRoutes.get(
  "/:notificationId",
  requirePermission("notification:view"),
  validateRequest({ params: notificationIdParamsSchema }),
  getNotificationController()
);

notificationRoutes.delete(
  "/:notificationId",
  requirePermission("notification:delete"),
  validateRequest({ params: notificationIdParamsSchema }),
  deleteNotificationController()
);
