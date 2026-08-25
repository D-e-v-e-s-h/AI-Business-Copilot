import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import type { ActivityLogIdParams } from "../dto/activity-log-id.params.js";
import { toActivityLogResponse } from "../dto/activity-log.response.js";
import type { ListActivityLogsQuery } from "../dto/list-activity-logs.query.js";
import type { GetActivityLogUseCase } from "../usecase/get-activity-log.usecase.js";
import type { ListActivityLogsUseCase } from "../usecase/list-activity-logs.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

// Pick<Class, "execute"> keeps these structurally typed, like every other
// controller in the codebase, so tests can inject a plain fake instead of a real
// class instance backed by real infrastructure.
export const listActivityLogsController = (listActivityLogs?: Pick<ListActivityLogsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = listActivityLogs ?? (await import("../index.js")).getListActivityLogsUseCase();
    const query = request.validated.query as ListActivityLogsQuery;
    const user = currentUser(request);

    const result = await useCase.execute({
      // Decision D6: always the verified token's company, never the request's.
      companyId: user.companyId,
      userId: query.userId,
      action: query.action,
      resource: query.resource,
      from: query.from,
      to: query.to,
      page: query.page,
      limit: query.limit
    });

    response.status(200).json({
      success: true,
      message: "Activity logs fetched successfully",
      data: result.items.map(toActivityLogResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages }
    });
  };

export const getActivityLogController = (getActivityLog?: Pick<GetActivityLogUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getActivityLog ?? (await import("../index.js")).getGetActivityLogUseCase();
    const params = request.validated.params as ActivityLogIdParams;
    const user = currentUser(request);

    const activityLog = await useCase.execute(user.companyId, params.activityLogId);

    response.status(200).json({
      success: true,
      message: "Activity log fetched successfully",
      data: toActivityLogResponse(activityLog)
    });
  };
