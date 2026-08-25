import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import type { ApplicationIdParams } from "../dto/application-id.params.js";
import type { CreateReportSettingsRequest } from "../dto/create-report-settings.request.js";
import type { ReportSettingIdParams } from "../dto/report-setting-id.params.js";
import { toReportSettingsResponse } from "../dto/report-settings.response.js";
import type { UpdateReportSettingsRequest } from "../dto/update-report-settings.request.js";
import type { CreateReportSettingsUseCase } from "../usecase/create-report-settings.usecase.js";
import type { GetReportSettingsUseCase } from "../usecase/get-report-settings.usecase.js";
import type { UpdateReportSettingsUseCase } from "../usecase/update-report-settings.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

export const createReportSettingsController = (
  createReportSettings?: Pick<CreateReportSettingsUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = createReportSettings ?? (await import("../index.js")).getCreateReportSettingsUseCase();
    const body = request.validated.body as CreateReportSettingsRequest;
    const user = currentUser(request);

    const reportSettings = await useCase.execute({ ...body, companyId: user.companyId });

    response.status(201).json({
      success: true,
      message: "Report settings created successfully",
      data: toReportSettingsResponse(reportSettings)
    });
  };

export const getReportSettingsController = (
  getReportSettings?: Pick<GetReportSettingsUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = getReportSettings ?? (await import("../index.js")).getGetReportSettingsUseCase();
    const params = request.validated.params as ApplicationIdParams;
    const user = currentUser(request);

    const reportSettings = await useCase.execute(user.companyId, params.applicationId);

    response.status(200).json({
      success: true,
      message: "Report settings fetched successfully",
      data: toReportSettingsResponse(reportSettings)
    });
  };

export const updateReportSettingsController = (
  updateReportSettings?: Pick<UpdateReportSettingsUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = updateReportSettings ?? (await import("../index.js")).getUpdateReportSettingsUseCase();
    const params = request.validated.params as ReportSettingIdParams;
    const body = request.validated.body as UpdateReportSettingsRequest;
    const user = currentUser(request);

    const reportSettings = await useCase.execute({
      ...body,
      companyId: user.companyId,
      userId: user.userId,
      reportSettingId: params.reportSettingId
    });

    response.status(200).json({
      success: true,
      message: "Report settings updated successfully",
      data: toReportSettingsResponse(reportSettings)
    });
  };
