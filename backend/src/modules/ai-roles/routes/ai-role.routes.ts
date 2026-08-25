import { Router } from "express";

import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import {
  activateAiRoleController,
  createAiRoleController,
  deactivateAiRoleController,
  getAiRoleController,
  listAiRolesController,
  updateAiRoleController
} from "../controller/ai-role.controller.js";
import { createAiRoleRequestSchema } from "../dto/create-ai-role.request.js";
import { listAiRolesQuerySchema } from "../dto/list-ai-roles.query.js";
import { roleIdParamsSchema } from "../dto/role-id.params.js";
import { updateAiRoleRequestSchema } from "../dto/update-ai-role.request.js";

/**
 * The six rows of Architecture_Design.excalidraw's frozen "AI Roles APIs"
 * table, each behind its own frozen `role:*` permission — `role:create`,
 * `role:view`, `role:update`, `role:activate` and `role:deactivate`, which have
 * been in the permission matrix and in `default-permission-matrix.ts` since
 * Milestone 7 and were until now enforced by nothing.
 *
 * There is deliberately no delete row: the frozen table defines none and the
 * matrix has no `role:delete`, so deactivation is the off switch.
 *
 * Registered with full paths beneath `/api/access-control`; `accessControlRoutes`
 * applies `authenticateJwt()` once for this router and the permission router.
 */
export const aiRoleRoutes = Router();

aiRoleRoutes.post(
  "/roles",
  requirePermission("role:create"),
  validateRequest({ body: createAiRoleRequestSchema }),
  createAiRoleController()
);

aiRoleRoutes.get(
  "/roles",
  requirePermission("role:view"),
  validateRequest({ query: listAiRolesQuerySchema }),
  listAiRolesController()
);

aiRoleRoutes.get(
  "/roles/:roleId",
  requirePermission("role:view"),
  validateRequest({ params: roleIdParamsSchema }),
  getAiRoleController()
);

aiRoleRoutes.patch(
  "/roles/:roleId",
  requirePermission("role:update"),
  validateRequest({ params: roleIdParamsSchema, body: updateAiRoleRequestSchema }),
  updateAiRoleController()
);

aiRoleRoutes.patch(
  "/roles/:roleId/activate",
  requirePermission("role:activate"),
  validateRequest({ params: roleIdParamsSchema }),
  activateAiRoleController()
);

aiRoleRoutes.patch(
  "/roles/:roleId/deactivate",
  requirePermission("role:deactivate"),
  validateRequest({ params: roleIdParamsSchema }),
  deactivateAiRoleController()
);
