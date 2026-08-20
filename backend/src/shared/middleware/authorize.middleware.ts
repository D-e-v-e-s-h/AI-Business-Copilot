import type { RequestHandler } from "express";

import type { PermissionChecker } from "../../modules/ai-permissions/usecase/check-permission.usecase.js";
import { AppError } from "../errors/app-error.js";
import { ERROR_CODES } from "../errors/error-codes.js";

const unauthorized = (): AppError => new AppError("Unauthorized", 401, ERROR_CODES.UNAUTHORIZED);
const forbidden = (): AppError => new AppError("Forbidden", 403, ERROR_CODES.FORBIDDEN);

export type RequirePermissionOptions = {
  checkPermission?: PermissionChecker;
};

/**
 * Reusable authorization (RBAC) middleware, e.g. requirePermission("analytics:view").
 * Must run after authenticateJwt so req.user is already populated.
 *
 * Delegates the actual permission lookup/check to the ai-permissions use case
 * (Firestore + Redis-backed) rather than accessing infrastructure here directly.
 */
export const requirePermission = (permission: string, options: RequirePermissionOptions = {}): RequestHandler =>
  async (request, _response, next) => {
    if (!request.user) {
      next(unauthorized());
      return;
    }

    const checkPermission =
      options.checkPermission ?? (await import("../../modules/ai-permissions/index.js")).getCheckPermissionUseCase();

    const granted = await checkPermission.execute({
      companyId: request.user.companyId,
      role: request.user.role,
      permission
    });

    if (!granted) {
      next(forbidden());
      return;
    }

    next();
  };
