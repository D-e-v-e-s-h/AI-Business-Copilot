import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { observeNotificationRecipient } from "../../../shared/middleware/observe-recipient.middleware.js";
import { postAuthRateLimit } from "../../../shared/middleware/rateLimit.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import {
  createReportSettingsController,
  getReportSettingsController,
  updateReportSettingsController
} from "../controller/report-settings.controller.js";
import { applicationIdParamsSchema } from "../dto/application-id.params.js";
import { createReportSettingsRequestSchema } from "../dto/create-report-settings.request.js";
import { reportSettingIdParamsSchema } from "../dto/report-setting-id.params.js";
import { updateReportSettingsRequestSchema } from "../dto/update-report-settings.request.js";

/**
 * Architecture_Design.excalidraw's frozen "REPORT SETTINGS APIs" table, in full:
 * POST /api/report-settings, GET /api/report-settings/:applicationId,
 * PATCH /api/report-settings/:reportSettingId.
 *
 * The frozen permission matrix defines only `report-settings:view` and
 * `report-settings:update` (Super Admin + Admin) — there is no
 * `report-settings:create`, so POST is guarded by the single mutation
 * permission that does exist rather than inventing a new one. This follows the
 * Milestone 8 precedent where the integration status endpoint reuses
 * `integration:view` because no dedicated permission was defined for it.
 */
export const reportSettingsRoutes = Router();

reportSettingsRoutes.use(authenticateJwt());
// Milestone 29 — Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   … → JWT Auth → Post-auth Rate Limit → Authorization → Validation.
// Immediately after authentication, which is the first point a verified
// companyId/userId exists, and ahead of everything that costs anything: a shed
// request never reaches requirePermission's Firestore/Redis lookup, never
// touches the recipient directory and never reaches a controller.
reportSettingsRoutes.use(postAuthRateLimit());
// Milestone 25 — "Users are recorded when they make an authenticated request"
// (Architecture_Design.excalidraw, notification_recipients). Registered with
// .use() straight after authentication so it sees only verified identities, and
// ahead of the routes because it neither awaits nor can fail them.
reportSettingsRoutes.use(observeNotificationRecipient());

reportSettingsRoutes.post(
  "/",
  requirePermission("report-settings:update"),
  validateRequest({ body: createReportSettingsRequestSchema }),
  createReportSettingsController()
);

reportSettingsRoutes.get(
  "/:applicationId",
  requirePermission("report-settings:view"),
  validateRequest({ params: applicationIdParamsSchema }),
  getReportSettingsController()
);

reportSettingsRoutes.patch(
  "/:reportSettingId",
  requirePermission("report-settings:update"),
  validateRequest({ params: reportSettingIdParamsSchema, body: updateReportSettingsRequestSchema }),
  updateReportSettingsController()
);
