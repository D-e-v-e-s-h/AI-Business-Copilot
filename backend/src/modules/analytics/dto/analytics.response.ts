import type { Analytics, AnalyticsMetric } from "../domain/entities/analytics.entity.js";

export interface AnalyticsResponse {
  analyticsId: string;
  companyId: string;
  applicationId: string;
  date: string;
  metrics: AnalyticsMetric[];
  aiSummary: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export const toAnalyticsResponse = (analytics: Analytics): AnalyticsResponse => ({
  analyticsId: analytics.analyticsId,
  companyId: analytics.companyId,
  applicationId: analytics.applicationId,
  date: analytics.date,
  metrics: analytics.metrics,
  aiSummary: analytics.aiSummary,
  status: analytics.status,
  createdAt: analytics.createdAt,
  updatedAt: analytics.updatedAt
});
