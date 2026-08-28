import { Router } from "express";

import { aiPermissionRoutes } from "../../ai-permissions/routes/ai-permission.routes.js";
import { authenticateJwt } from "../../../shared/middleware/auth.middleware.js";
import { observeNotificationRecipient } from "../../../shared/middleware/observe-recipient.middleware.js";
import { postAuthRateLimit } from "../../../shared/middleware/rateLimit.middleware.js";
import { aiRoleRoutes } from "./ai-role.routes.js";

/**
 * `/api/access-control` — Architecture_Design.excalidraw's "ACCESS CONTROL
 * APIs" block, whose two tables (AI Roles APIs, AI Permissions APIs) share one
 * mount path while living in two modules.
 *
 * This thin parent exists for the same reason `chatRoutes` mounts the
 * conversation and message sub-routers: `authenticateJwt()` is applied **once**
 * and inherited by both. Mounting the two routers separately in `app.ts` would
 * make every `/roles/:roleId/permissions` request verify the JWT twice, because
 * the roles router's `.use()`-registered authentication covers the whole mount
 * point and then falls through to the next router.
 *
 * It lives in the ai-roles module because roles are the primary resource here —
 * every permission row except `GET /permissions` is addressed through
 * `/roles/:roleId`.
 *
 * Route ordering between the two sub-routers is not load-bearing: `/roles/:roleId`
 * matches a single path segment, so it can never capture `/roles/:roleId/permissions`,
 * and `/roles/:roleId/activate` differs from it in the final literal segment.
 */
export const accessControlRoutes = Router();

accessControlRoutes.use(authenticateJwt());
// Milestone 29 — Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   … → JWT Auth → Post-auth Rate Limit → Authorization → Validation.
// Immediately after authentication, which is the first point a verified
// companyId/userId exists, and ahead of everything that costs anything: a shed
// request never reaches requirePermission's Firestore/Redis lookup, never
// touches the recipient directory and never reaches a controller.
accessControlRoutes.use(postAuthRateLimit());
// Milestone 25 — "Users are recorded when they make an authenticated request"
// (Architecture_Design.excalidraw, notification_recipients). Registered with
// .use() straight after authentication so it sees only verified identities, and
// ahead of the routes because it neither awaits nor can fail them.
accessControlRoutes.use(observeNotificationRecipient());

accessControlRoutes.use(aiRoleRoutes);
accessControlRoutes.use(aiPermissionRoutes);
