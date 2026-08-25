import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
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
