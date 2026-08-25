import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import { toAiRoleResponse } from "../dto/ai-role.response.js";
import type { CreateAiRoleRequest } from "../dto/create-ai-role.request.js";
import type { ListAiRolesQuery } from "../dto/list-ai-roles.query.js";
import type { RoleIdParams } from "../dto/role-id.params.js";
import type { UpdateAiRoleRequest } from "../dto/update-ai-role.request.js";
import type { ActivateAiRoleUseCase } from "../usecase/activate-ai-role.usecase.js";
import type { CreateAiRoleUseCase } from "../usecase/create-ai-role.usecase.js";
import type { DeactivateAiRoleUseCase } from "../usecase/deactivate-ai-role.usecase.js";
import type { GetAiRoleUseCase } from "../usecase/get-ai-role.usecase.js";
import type { ListAiRolesUseCase } from "../usecase/list-ai-roles.usecase.js";
import type { UpdateAiRoleUseCase } from "../usecase/update-ai-role.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const companyIdOf = (request: Request): string => (request.user as AuthenticatedUser).companyId;

// Pick<Class, "execute"> keeps these structurally typed, like every other
// controller in the codebase, so tests can inject a plain fake instead of a real
// class instance backed by real infrastructure.
export const createAiRoleController = (createAiRole?: Pick<CreateAiRoleUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = createAiRole ?? (await import("../index.js")).getCreateAiRoleUseCase();
    const body = request.validated.body as CreateAiRoleRequest;

    const role = await useCase.execute({
      companyId: companyIdOf(request),
      roleName: body.roleName,
      mappedMainRole: body.mappedMainRole
    });

    response.status(201).json({
      success: true,
      message: "AI role created successfully",
      data: toAiRoleResponse(role)
    });
  };

export const listAiRolesController = (listAiRoles?: Pick<ListAiRolesUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = listAiRoles ?? (await import("../index.js")).getListAiRolesUseCase();
    const query = request.validated.query as ListAiRolesQuery;

    const result = await useCase.execute({
      companyId: companyIdOf(request),
      isActive: query.isActive,
      page: query.page,
      limit: query.limit
    });

    response.status(200).json({
      success: true,
      message: "AI roles fetched successfully",
      data: result.items.map(toAiRoleResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages }
    });
  };

export const getAiRoleController = (getAiRole?: Pick<GetAiRoleUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getAiRole ?? (await import("../index.js")).getGetAiRoleUseCase();
    const params = request.validated.params as RoleIdParams;

    const role = await useCase.execute(companyIdOf(request), params.roleId);

    response.status(200).json({
      success: true,
      message: "AI role fetched successfully",
      data: toAiRoleResponse(role)
    });
  };

export const updateAiRoleController = (updateAiRole?: Pick<UpdateAiRoleUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = updateAiRole ?? (await import("../index.js")).getUpdateAiRoleUseCase();
    const params = request.validated.params as RoleIdParams;
    const body = request.validated.body as UpdateAiRoleRequest;

    const role = await useCase.execute({
      companyId: companyIdOf(request),
      aiRoleId: params.roleId,
      ...(body.roleName === undefined ? {} : { roleName: body.roleName }),
      ...(body.mappedMainRole === undefined ? {} : { mappedMainRole: body.mappedMainRole })
    });

    response.status(200).json({
      success: true,
      message: "AI role updated successfully",
      data: toAiRoleResponse(role)
    });
  };

export const activateAiRoleController = (activateAiRole?: Pick<ActivateAiRoleUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = activateAiRole ?? (await import("../index.js")).getActivateAiRoleUseCase();
    const params = request.validated.params as RoleIdParams;

    const role = await useCase.execute(companyIdOf(request), params.roleId);

    response.status(200).json({
      success: true,
      message: "AI role activated successfully",
      data: toAiRoleResponse(role)
    });
  };

export const deactivateAiRoleController = (deactivateAiRole?: Pick<DeactivateAiRoleUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = deactivateAiRole ?? (await import("../index.js")).getDeactivateAiRoleUseCase();
    const params = request.validated.params as RoleIdParams;

    const role = await useCase.execute(companyIdOf(request), params.roleId);

    response.status(200).json({
      success: true,
      message: "AI role deactivated successfully",
      data: toAiRoleResponse(role)
    });
  };
