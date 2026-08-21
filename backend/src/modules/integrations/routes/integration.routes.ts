import { Router } from "express";

import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { requirePermission } from "../../../shared/middleware/authorize.middleware.js";
import { validateRequest } from "../../../shared/middleware/validation.middleware.js";
import {
  activateIntegrationController,
  createIntegrationController,
  deactivateIntegrationController,
  generateToolsController,
  getIntegrationController,
  getIntegrationStatusController,
  listIntegrationsController,
  testConnectionController,
  updateIntegrationController
} from "../controller/integration.controller.js";
import { createIntegrationRequestSchema } from "../dto/create-integration.request.js";
import { integrationIdParamsSchema } from "../dto/integration-id.params.js";
import { listIntegrationsQuerySchema } from "../dto/list-integrations.query.js";
import { updateIntegrationRequestSchema } from "../dto/update-integration.request.js";

/**
 * Route → Controller → Use Case → Repository Interface → Repository Implementation.
 * Every route below runs: JWT authentication → RBAC authorization → Zod validation → controller,
 * per PROJECT_CONTEXT.md Chapter 7 "Middleware Order".
 */
export const integrationRoutes = Router();

integrationRoutes.use(authenticateJwt());

integrationRoutes.post(
  "/",
  requirePermission("integration:create"),
  validateRequest({ body: createIntegrationRequestSchema }),
  createIntegrationController()
);

integrationRoutes.get(
  "/",
  requirePermission("integration:view"),
  validateRequest({ query: listIntegrationsQuerySchema }),
  listIntegrationsController()
);

integrationRoutes.get(
  "/:integrationId",
  requirePermission("integration:view"),
  validateRequest({ params: integrationIdParamsSchema }),
  getIntegrationController()
);

integrationRoutes.patch(
  "/:integrationId",
  requirePermission("integration:update"),
  validateRequest({ params: integrationIdParamsSchema, body: updateIntegrationRequestSchema }),
  updateIntegrationController()
);

integrationRoutes.patch(
  "/:integrationId/activate",
  requirePermission("integration:activate"),
  validateRequest({ params: integrationIdParamsSchema }),
  activateIntegrationController()
);

integrationRoutes.patch(
  "/:integrationId/deactivate",
  requirePermission("integration:deactivate"),
  validateRequest({ params: integrationIdParamsSchema }),
  deactivateIntegrationController()
);

integrationRoutes.get(
  "/:integrationId/status",
  requirePermission("integration:view"),
  validateRequest({ params: integrationIdParamsSchema }),
  getIntegrationStatusController()
);

integrationRoutes.post(
  "/:integrationId/test-connection",
  requirePermission("integration:test-connection"),
  validateRequest({ params: integrationIdParamsSchema }),
  testConnectionController()
);

integrationRoutes.post(
  "/:integrationId/generate-tools",
  requirePermission("integration:generate-tools"),
  validateRequest({ params: integrationIdParamsSchema }),
  generateToolsController()
);
