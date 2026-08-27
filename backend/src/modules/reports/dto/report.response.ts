import type { StoredReport } from "../domain/entities/stored-report.entity.js";

/**
 * The list response never exposes `storagePath`: it is an internal bucket
 * location, and a client that had it could do nothing with it anyway — the
 * bytes are only reachable through the authenticated download route. This is
 * the same treatment `integration.response.ts` gives `swaggerHash` and raw
 * credentials.
 *
 * `expiresAt` is stored as a Firestore Timestamp (it is the TTL field) and is
 * published as an ISO-8601 string, so the API surface stays uniform with every
 * other timestamp the system returns.
 */
export interface ReportResponse {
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

export const toReportResponse = (report: StoredReport): ReportResponse => ({
  reportId: report.reportId,
  companyId: report.companyId,
  applicationId: report.applicationId,
  reportSettingId: report.reportSettingId,
  reportDate: report.reportDate,
  fileName: report.fileName,
  contentType: report.contentType,
  fileSize: report.fileSize,
  createdAt: report.createdAt,
  expiresAt: report.expiresAt.toISOString()
});
