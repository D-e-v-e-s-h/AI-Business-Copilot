import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import type { ListReportsQuery } from "../dto/list-reports.query.js";
import type { ReportIdParams } from "../dto/report-id.params.js";
import { toReportResponse } from "../dto/report.response.js";
import type { DownloadReportUseCase } from "../usecase/download-report.usecase.js";
import type { ListReportsUseCase } from "../usecase/list-reports.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

export const listReportsController = (listReports?: Pick<ListReportsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = listReports ?? (await import("../index.js")).getListReportsUseCase();
    const query = request.validated.query as ListReportsQuery;
    const user = currentUser(request);

    // companyId comes from the verified token and nowhere else. The query
    // schema is `.strict()`, so a client that sends `?companyId=` is rejected
    // before reaching here rather than having the value ignored.
    const result = await useCase.execute({
      companyId: user.companyId,
      applicationId: query.applicationId,
      from: query.from,
      to: query.to,
      page: query.page,
      limit: query.limit
    });

    response.status(200).json({
      success: true,
      message: "Reports fetched successfully",
      data: result.items.map(toReportResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages }
    });
  };

/**
 * The one endpoint in the system that does not answer with the frozen
 * `{success, message, data}` envelope — "GET /api/reports/:reportId returns the
 * PDF as a binary application/pdf response. It is an intentional exception to
 * the standard response envelope. Error responses continue to use the standard
 * response envelope."
 *
 * The exception is confined to the success path, and it is confined to this
 * function: every failure below is an `AppError` thrown by the use case, which
 * `errorMiddleware` renders in the standard envelope exactly like any other
 * 404. Nothing is written to the response before the PDF is in hand, so an
 * error can never arrive after headers have been sent.
 */
export const downloadReportController = (downloadReport?: Pick<DownloadReportUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = downloadReport ?? (await import("../index.js")).getDownloadReportUseCase();
    const params = request.validated.params as ReportIdParams;
    const user = currentUser(request);

    const { report, pdf } = await useCase.execute(user.companyId, params.reportId);

    response.status(200);
    response.setHeader("Content-Type", report.contentType);
    response.setHeader("Content-Length", String(pdf.byteLength));
    // `attachment` rather than `inline`: the response is a generated document to
    // keep, and it also stops a browser rendering customer business data in a
    // tab it might then treat as same-origin content.
    response.setHeader("Content-Disposition", `attachment; filename="${report.fileName}"`);
    response.send(pdf);
  };
