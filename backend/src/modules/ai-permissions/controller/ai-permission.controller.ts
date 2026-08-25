import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import { toRolePermissionsResponse, toUpdatedRolePermissionsResponse } from "../dto/ai-permission.response.js";
import type { RoleIdParams } from "../dto/role-id.params.js";
import type { UpdateRolePermissionsRequest } from "../dto/update-role-permissions.request.js";
import type { GetRolePermissionsUseCase } from "../usecase/get-role-permissions.usecase.js";
import type { ListAvailablePermissionsUseCase } from "../usecase/list-available-permissions.usecase.js";
import type { UpdateRolePermissionsUseCase } from "../usecase/update-role-permissions.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const companyIdOf = (request: Request): string => (request.user as AuthenticatedUser).companyId;

export const listAvailablePermissionsController = (
  listAvailablePermissions?: Pick<ListAvailablePermissionsUseCase, "execute">
): RequestHandler =>
  async (_request, response) => {
    const useCase = listAvailablePermissions ?? (await import("../index.js")).getListAvailablePermissionsUseCase();

    const permissions = await useCase.execute();

    response.status(200).json({
      success: true,
      message: "Available AI permissions fetched successfully",
      data: [...permissions]
    });
  };

export const getRolePermissionsController = (
  getRolePermissions?: Pick<GetRolePermissionsUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = getRolePermissions ?? (await import("../index.js")).getGetRolePermissionsUseCase();
    const params = request.validated.params as RoleIdParams;

    const result = await useCase.execute(companyIdOf(request), params.roleId);

    response.status(200).json({
      success: true,
      message: "Role permissions fetched successfully",
      data: toRolePermissionsResponse(result)
    });
  };

export const updateRolePermissionsController = (
  updateRolePermissions?: Pick<UpdateRolePermissionsUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = updateRolePermissions ?? (await import("../index.js")).getUpdateRolePermissionsUseCase();
    const params = request.validated.params as RoleIdParams;
    const body = request.validated.body as UpdateRolePermissionsRequest;

    const permission = await useCase.execute({
      companyId: companyIdOf(request),
      roleId: params.roleId,
      permissions: [...body.permissions]
    });

    response.status(200).json({
      success: true,
      message: "Role permissions updated successfully",
      data: toUpdatedRolePermissionsResponse(permission)
    });
  };
