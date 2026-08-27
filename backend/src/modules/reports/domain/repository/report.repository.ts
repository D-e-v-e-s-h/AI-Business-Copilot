import type { StoredReport } from "../entities/stored-report.entity.js";

/**
 * The frozen `GET /api/reports` query contract. `companyId` is not here because
 * it is never a filter a caller supplies — it is the scope, taken from the
 * verified JWT and passed separately.
 */
export type ListReportsFilter = {
  applicationId?: string;
  /** Inclusive `YYYY-MM-DD` bounds on `reportDate`. */
  from?: string;
  to?: string;
  page: number;
  limit: number;
  /** Reports whose `expiresAt` is at or before this instant are excluded. */
  now: Date;
};

export type ListReportsResult = {
  items: StoredReport[];
  total: number;
};

export interface ReportRepository {
  /**
   * Upsert by the deterministic `reportId`, so a retried report-generation job
   * converges on one document instead of adding one per attempt.
   */
  save(report: StoredReport): Promise<void>;
  /** Company-scoped: another tenant's report reads as absent, never as forbidden. */
  findById(companyId: string, reportId: string): Promise<StoredReport | null>;
  listByCompany(companyId: string, filter: ListReportsFilter): Promise<ListReportsResult>;
}
