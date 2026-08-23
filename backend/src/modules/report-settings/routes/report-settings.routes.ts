import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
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
