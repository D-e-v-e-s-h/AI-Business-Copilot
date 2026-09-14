import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import type { CreateIntegrationRequest } from "../dto/create-integration.request.js";
import { parseCredentials } from "../dto/credentials.schema.js";
import { toGenerateToolsResponse } from "../dto/generate-tools.response.js";
import type { IntegrationIdParams } from "../dto/integration-id.params.js";
import { toIntegrationResponse } from "../dto/integration.response.js";
import { toIntegrationStatusResponse } from "../dto/integration-status.response.js";
import { toTestConnectionResponse } from "../dto/test-connection.response.js";
import type { ListIntegrationsQuery } from "../dto/list-integrations.query.js";
import type { UpdateIntegrationRequest } from "../dto/update-integration.request.js";
import type { ActivateIntegrationUseCase } from "../usecase/activate-integration.usecase.js";
import type { CreateIntegrationUseCase } from "../usecase/create-integration.usecase.js";
import type { DeactivateIntegrationUseCase } from "../usecase/deactivate-integration.usecase.js";
import type { GenerateToolsUseCase } from "../usecase/generate-tools.usecase.js";
import type { GetIntegrationStatusUseCase } from "../usecase/get-integration-status.usecase.js";
import type { GetIntegrationUseCase } from "../usecase/get-integration.usecase.js";
import type { ListIntegrationsUseCase } from "../usecase/list-integrations.usecase.js";
import type { TestConnectionUseCase } from "../usecase/test-connection.usecase.js";
import type { UpdateIntegrationUseCase } from "../usecase/update-integration.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

// Pick<Class, "execute"> (rather than the concrete class) keeps these structurally
// typed, like PermissionChecker in authorize.middleware.ts, so tests can inject a
// plain fake object instead of a real class instance backed by real infrastructure.
export const createIntegrationController = (createIntegration?: Pick<CreateIntegrationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = createIntegration ?? (await import("../index.js")).getCreateIntegrationUseCase();
    const body = request.validated.body as CreateIntegrationRequest;
    const user = currentUser(request);

    const integration = await useCase.execute({
      companyId: user.companyId,
      userId: user.userId,
      applicationName: body.applicationName,
      applicationType: body.applicationType,
      baseApiUrl: body.baseApiUrl,
      swaggerUrl: body.swaggerUrl,
      allowedOrigins: body.allowedOrigins ?? [],
      authenticationType: body.authenticationType,
      credentials: parseCredentials(body.authenticationType, body.credentials),
      injectSettings: body.injectSettings,
      settingsPath: body.settingsPath ?? null
    });

    response.status(201).json({
      success: true,
      message: "Integration created successfully",
      data: toIntegrationResponse(integration)
    });
  };

export const listIntegrationsController = (listIntegrations?: Pick<ListIntegrationsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = listIntegrations ?? (await import("../index.js")).getListIntegrationsUseCase();
    const query = request.validated.query as ListIntegrationsQuery;
    const user = currentUser(request);

    const result = await useCase.execute({
      companyId: user.companyId,
      page: query.page,
      limit: query.limit,
      status: query.status
    });

    response.status(200).json({
      success: true,
      message: "Integrations fetched successfully",
      data: result.items.map(toIntegrationResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages }
    });
  };

export const getIntegrationController = (getIntegration?: Pick<GetIntegrationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getIntegration ?? (await import("../index.js")).getGetIntegrationUseCase();
    const params = request.validated.params as IntegrationIdParams;
    const user = currentUser(request);

    const integration = await useCase.execute(user.companyId, params.integrationId);

    response.status(200).json({
      success: true,
      message: "Integration fetched successfully",
      data: toIntegrationResponse(integration)
    });
  };

export const updateIntegrationController = (updateIntegration?: Pick<UpdateIntegrationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = updateIntegration ?? (await import("../index.js")).getUpdateIntegrationUseCase();
    const params = request.validated.params as IntegrationIdParams;
    const body = request.validated.body as UpdateIntegrationRequest;
    const user = currentUser(request);

    const integration = await useCase.execute({
      companyId: user.companyId,
      userId: user.userId,
      integrationId: params.integrationId,
      applicationName: body.applicationName,
      applicationType: body.applicationType,
      baseApiUrl: body.baseApiUrl,
      swaggerUrl: body.swaggerUrl,
      allowedOrigins: body.allowedOrigins,
      authenticationType: body.authenticationType,
      credentials:
        body.authenticationType !== undefined ? parseCredentials(body.authenticationType, body.credentials) : undefined,
      injectSettings: body.injectSettings,
      settingsPath: body.settingsPath
    });

    response.status(200).json({
      success: true,
      message: "Integration updated successfully",
      data: toIntegrationResponse(integration)
    });
  };

export const activateIntegrationController = (activateIntegration?: Pick<ActivateIntegrationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = activateIntegration ?? (await import("../index.js")).getActivateIntegrationUseCase();
    const params = request.validated.params as IntegrationIdParams;
    const user = currentUser(request);

    const integration = await useCase.execute(user.companyId, params.integrationId, user.userId);

    response.status(200).json({
      success: true,
      message: "Integration activated successfully",
      data: toIntegrationResponse(integration)
    });
  };

export const deactivateIntegrationController = (deactivateIntegration?: Pick<DeactivateIntegrationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = deactivateIntegration ?? (await import("../index.js")).getDeactivateIntegrationUseCase();
    const params = request.validated.params as IntegrationIdParams;
    const user = currentUser(request);

    const integration = await useCase.execute(user.companyId, params.integrationId, user.userId);

    response.status(200).json({
      success: true,
      message: "Integration deactivated successfully",
      data: toIntegrationResponse(integration)
    });
  };

export const getIntegrationStatusController = (getIntegrationStatus?: Pick<GetIntegrationStatusUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getIntegrationStatus ?? (await import("../index.js")).getGetIntegrationStatusUseCase();
    const params = request.validated.params as IntegrationIdParams;
    const user = currentUser(request);

    const status = await useCase.execute(user.companyId, params.integrationId);

    response.status(200).json({
      success: true,
      message: "Integration status fetched successfully",
      data: toIntegrationStatusResponse(status)
    });
  };

export const testConnectionController = (testConnection?: Pick<TestConnectionUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = testConnection ?? (await import("../index.js")).getTestConnectionUseCase();
    const params = request.validated.params as IntegrationIdParams;
    const user = currentUser(request);

    const result = await useCase.execute(user.companyId, params.integrationId);

    response.status(200).json({
      success: true,
      message: result.success ? "Connection verified successfully" : "Connection test failed",
      data: toTestConnectionResponse(result)
    });
  };

export const generateToolsController = (generateTools?: Pick<GenerateToolsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = generateTools ?? (await import("../index.js")).getGenerateToolsUseCase();
    const params = request.validated.params as IntegrationIdParams;
    const user = currentUser(request);

    const result = await useCase.execute(user.companyId, params.integrationId, user.userId);

    response.status(200).json({
      success: true,
      message: "Tools generated successfully",
      data: toGenerateToolsResponse(result)
    });
  };
