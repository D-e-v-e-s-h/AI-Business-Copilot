import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { observeNotificationRecipient } from "../../../shared/middleware/observe-recipient.middleware.js";
import { postAuthRateLimit } from "../../../shared/middleware/rateLimit.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import { getActivityLogController, listActivityLogsController } from "../controller/activity-log.controller.js";
import { activityLogIdParamsSchema } from "../dto/activity-log-id.params.js";
import { listActivityLogsQuerySchema } from "../dto/list-activity-logs.query.js";

/**
 * JWT authentication → RBAC authorization → Zod validation → controller, per
 * PROJECT_CONTEXT.md Chapter 7 "Middleware Order". Matches Architecture_Design.
 * excalidraw's frozen "ACTIVITY LOGS APIs" table exactly — two read-only
 * endpoints. No write endpoint exists: the trigger table shows activity logs
 * being created by business operations, not by clients, so logs are written
 * only through the internal `ActivityLogger` port.
 *
 * `activity-log:view` is the single frozen activity-log permission (Super Admin
 * and Admin only), so it guards both rows.
 */
export const activityLogRoutes = Router();

activityLogRoutes.use(authenticateJwt());
// Milestone 29 — Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   … → JWT Auth → Post-auth Rate Limit → Authorization → Validation.
// Immediately after authentication, which is the first point a verified
// companyId/userId exists, and ahead of everything that costs anything: a shed
// request never reaches requirePermission's Firestore/Redis lookup, never
// touches the recipient directory and never reaches a controller.
activityLogRoutes.use(postAuthRateLimit());
// Milestone 25 — "Users are recorded when they make an authenticated request"
// (Architecture_Design.excalidraw, notification_recipients). Registered with
// .use() straight after authentication so it sees only verified identities, and
// ahead of the routes because it neither awaits nor can fail them.
activityLogRoutes.use(observeNotificationRecipient());

activityLogRoutes.get(
  "/",
  requirePermission("activity-log:view"),
  validateRequest({ query: listActivityLogsQuerySchema }),
  listActivityLogsController()
);

activityLogRoutes.get(
  "/:activityLogId",
  requirePermission("activity-log:view"),
  validateRequest({ params: activityLogIdParamsSchema }),
  getActivityLogController()
);
