import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import type { AnalyticsIdParams } from "../dto/analytics-id.params.js";
import { toAnalyticsResponse } from "../dto/analytics.response.js";
import type { ApplicationIdParams } from "../dto/application-id.params.js";
import type { ListAnalyticsForApplicationQuery } from "../dto/list-analytics-for-application.query.js";
import type { ListAnalyticsQuery } from "../dto/list-analytics.query.js";
import type { GetAnalyticsUseCase } from "../usecase/get-analytics.usecase.js";
import type { ListAnalyticsForApplicationUseCase } from "../usecase/list-analytics-for-application.usecase.js";
import type { ListAnalyticsUseCase } from "../usecase/list-analytics.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

export const listAnalyticsController = (listAnalytics?: Pick<ListAnalyticsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = listAnalytics ?? (await import("../index.js")).getListAnalyticsUseCase();
    const query = request.validated.query as ListAnalyticsQuery;
    const user = currentUser(request);

    const result = await useCase.execute({ companyId: user.companyId, page: query.page, limit: query.limit });

    response.status(200).json({
      success: true,
      message: "Analytics fetched successfully",
      data: result.items.map(toAnalyticsResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages }
    });
  };

export const getAnalyticsController = (getAnalytics?: Pick<GetAnalyticsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getAnalytics ?? (await import("../index.js")).getGetAnalyticsUseCase();
    const params = request.validated.params as AnalyticsIdParams;
    const user = currentUser(request);

    const analytics = await useCase.execute(user.companyId, params.analyticsId);

    response.status(200).json({
      success: true,
      message: "Analytics record fetched successfully",
      data: toAnalyticsResponse(analytics)
    });
  };

export const listAnalyticsForApplicationController = (
  listAnalyticsForApplication?: Pick<ListAnalyticsForApplicationUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = listAnalyticsForApplication ?? (await import("../index.js")).getListAnalyticsForApplicationUseCase();
    const params = request.validated.params as ApplicationIdParams;
    const query = request.validated.query as ListAnalyticsForApplicationQuery;
    const user = currentUser(request);

    const items = await useCase.execute({
      companyId: user.companyId,
      applicationId: params.applicationId,
      from: query.from,
      to: query.to,
      limit: query.limit
    });

    response.status(200).json({
      success: true,
      message: "Analytics fetched successfully",
      data: items.map(toAnalyticsResponse)
    });
  };
