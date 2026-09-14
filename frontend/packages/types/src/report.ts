/**
 * Mirrors `ReportResponse` from `/api/reports`. Reports are produced by the
 * scheduled pipeline and removed by retention, so there is no create, update or
 * delete endpoint. `GET /api/reports/:reportId` returns the PDF bytes, not this
 * shape - request it as a blob.
 */

export interface Report {
  reportId: string;
  companyId: string;
  applicationId: string;
  reportSettingId: string;
  reportDate: string;
  fileName: string;
  contentType: string;
  fileSize: number;
  createdAt: string;
  expiresAt: string;
}
