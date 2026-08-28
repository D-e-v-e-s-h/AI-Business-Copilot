import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { observeNotificationRecipient } from "../../../shared/middleware/observe-recipient.middleware.js";
import { postAuthRateLimit } from "../../../shared/middleware/rateLimit.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import { downloadReportController, listReportsController } from "../controller/report.controller.js";
import { listReportsQuerySchema } from "../dto/list-reports.query.js";
import { reportIdParamsSchema } from "../dto/report-id.params.js";

/**
 * Architecture_Design.excalidraw's "REPORTS APIS" table, exactly — two GET rows
 * and nothing else. No POST/PATCH/DELETE exists anywhere in the architecture:
 * reports are produced by the scheduled pipeline and removed by retention, so
 * there is nothing for a client to create, edit or delete.
 *
 * JWT authentication → RBAC authorization → Zod validation → controller, per
 * Chapter 7 "Middleware Order". Both rows carry `report-settings:view`, the
 * permission the table names — no `report:view` was invented, and the frozen
 * permission matrix is unchanged. It is the same permission the Milestone 26
 * delivery-failure notification is addressed to, so whoever is told a report
 * exists is exactly who can fetch it.
 */
export const reportRoutes = Router();

reportRoutes.use(authenticateJwt());
// Milestone 29 — Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   … → JWT Auth → Post-auth Rate Limit → Authorization → Validation.
// Immediately after authentication, which is the first point a verified
// companyId/userId exists, and ahead of everything that costs anything: a shed
// request never reaches requirePermission's Firestore/Redis lookup, never
// touches the recipient directory and never reaches a controller.
reportRoutes.use(postAuthRateLimit());
// Milestone 25 — "Users are recorded when they make an authenticated request."
reportRoutes.use(observeNotificationRecipient());

reportRoutes.get(
  "/",
  requirePermission("report-settings:view"),
  validateRequest({ query: listReportsQuerySchema }),
  listReportsController()
);

reportRoutes.get(
  "/:reportId",
  requirePermission("report-settings:view"),
  validateRequest({ params: reportIdParamsSchema }),
  downloadReportController()
);
