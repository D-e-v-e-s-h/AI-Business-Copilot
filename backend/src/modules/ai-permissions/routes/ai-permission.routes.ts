import { Router } from "express";

import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import {
  getRolePermissionsController,
  listAvailablePermissionsController,
  updateRolePermissionsController
} from "../controller/ai-permission.controller.js";
import { noQueryParametersSchema } from "../dto/no-query-parameters.query.js";
import { roleIdParamsSchema } from "../dto/role-id.params.js";
import { updateRolePermissionsRequestSchema } from "../dto/update-role-permissions.request.js";

/**
 * The three rows of Architecture_Design.excalidraw's frozen "AI Permissions
 * APIs" table, using the two frozen `permission:*` permissions (Super Admin +
 * Admin may view; only Super Admin may update).
 *
 * Registered with full paths beneath `/api/access-control`, and mounted by
 * `accessControlRoutes`, which applies `authenticateJwt()` once for both
 * sub-routers — the Milestone 19 chat-router precedent. There is deliberately
 * no authentication middleware here.
 *
 * There is no create or delete row: a role's permissions are one document that
 * `PATCH` upserts (decision 8), and the permission *vocabulary* is a frozen
 * code constant, not a collection a company can add to.
 */
export const aiPermissionRoutes = Router();

aiPermissionRoutes.get(
  "/permissions",
  requirePermission("permission:view"),
  validateRequest({ query: noQueryParametersSchema }),
  listAvailablePermissionsController()
);

aiPermissionRoutes.get(
  "/roles/:roleId/permissions",
  requirePermission("permission:view"),
  validateRequest({ params: roleIdParamsSchema }),
  getRolePermissionsController()
);

aiPermissionRoutes.patch(
  "/roles/:roleId/permissions",
  requirePermission("permission:update"),
  validateRequest({ params: roleIdParamsSchema, body: updateRolePermissionsRequestSchema }),
  updateRolePermissionsController()
);
