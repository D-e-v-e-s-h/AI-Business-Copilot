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
  findById(companyId: string, analyticsId: string): Promise<Analytics | null>;
  listByCompany(companyId: string, filter: ListAnalyticsFilter): Promise<ListAnalyticsResult>;
  listByApplication(companyId: string, applicationId: string, filter: ListAnalyticsForApplicationFilter): Promise<Analytics[]>;
}
