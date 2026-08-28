import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { observeNotificationRecipient } from "../../../shared/middleware/observe-recipient.middleware.js";
import { postAuthRateLimit } from "../../../shared/middleware/rateLimit.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import {
  getAnalyticsController,
  listAnalyticsController,
  listAnalyticsForApplicationController
} from "../controller/analytics.controller.js";
import { analyticsIdParamsSchema } from "../dto/analytics-id.params.js";
import { applicationIdParamsSchema } from "../dto/application-id.params.js";
import { listAnalyticsForApplicationQuerySchema } from "../dto/list-analytics-for-application.query.js";
import { listAnalyticsQuerySchema } from "../dto/list-analytics.query.js";

/**
 * Route → Controller → Use Case → Domain/Repository Interface → Infrastructure Repository.
 * JWT authentication → RBAC authorization → Zod validation → controller, per
 * PROJECT_CONTEXT.md Chapter 7 "Middleware Order". Matches Architecture_Design.
 * excalidraw's frozen "ANALYTICS APIs" table exactly — three read-only endpoints
 * over pre-calculated analytics snapshots (the Reports pipeline that writes them
 * is out of scope for this milestone). No create/update/delete API is defined.
 */
export const analyticsRoutes = Router();

analyticsRoutes.use(authenticateJwt());
// Milestone 29 — Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   … → JWT Auth → Post-auth Rate Limit → Authorization → Validation.
// Immediately after authentication, which is the first point a verified
// companyId/userId exists, and ahead of everything that costs anything: a shed
// request never reaches requirePermission's Firestore/Redis lookup, never
// touches the recipient directory and never reaches a controller.
analyticsRoutes.use(postAuthRateLimit());
// Milestone 25 — "Users are recorded when they make an authenticated request"
// (Architecture_Design.excalidraw, notification_recipients). Registered with
// .use() straight after authentication so it sees only verified identities, and
// ahead of the routes because it neither awaits nor can fail them.
analyticsRoutes.use(observeNotificationRecipient());

analyticsRoutes.get(
  "/",
  requirePermission("analytics:view"),
  validateRequest({ query: listAnalyticsQuerySchema }),
  listAnalyticsController()
);

analyticsRoutes.get(
  "/application/:applicationId",
  requirePermission("analytics:view"),
  validateRequest({ params: applicationIdParamsSchema, query: listAnalyticsForApplicationQuerySchema }),
  listAnalyticsForApplicationController()
);

analyticsRoutes.get(
  "/:analyticsId",
  requirePermission("analytics:view"),
  validateRequest({ params: analyticsIdParamsSchema }),
  getAnalyticsController()
);
