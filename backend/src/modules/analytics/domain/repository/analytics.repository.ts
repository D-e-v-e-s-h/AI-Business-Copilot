import type { Analytics } from "../entities/analytics.entity.js";

export type ListAnalyticsFilter = {
  page: number;
  limit: number;
};

export type ListAnalyticsResult = {
  items: Analytics[];
  total: number;
};

export type ListAnalyticsForApplicationFilter = {
  from?: string;
  to?: string;
  limit: number;
};

export interface AnalyticsRepository {
  /**
   * The "Store Analytics" step of the Report Generation Flow (Milestone 15).
   * The read APIs remain unchanged — this is the only write, and the module
   * still never computes metrics itself.
   */
  save(analytics: Analytics): Promise<void>;
  /**
   * Company- and application-scoped lookup of the snapshot for one date.
   * "Each document represents analytics for one date"
   * (Architecture_Design.excalidraw), so re-running report generation reuses
   * the existing document instead of creating a duplicate.
   */
  findByApplicationAndDate(companyId: string, applicationId: string, date: string): Promise<Analytics | null>;
  findById(companyId: string, analyticsId: string): Promise<Analytics | null>;
  listByCompany(companyId: string, filter: ListAnalyticsFilter): Promise<ListAnalyticsResult>;
  listByApplication(companyId: string, applicationId: string, filter: ListAnalyticsForApplicationFilter): Promise<Analytics[]>;
}
