export interface AnalyticsMetric {
  key: string;
  label: string;
  value: number;
}

/**
 * Analytics entity (Architecture_Design.excalidraw "analytics" collection).
 * Each document is a pre-calculated snapshot of business metrics for one
 * company/application/date ("Think of it as a snapshot of the business at a
 * particular time"), produced by the Reports pipeline (out of scope for this
 * milestone — see PROJECT_CONTEXT.md "Daily Analytics Report"). This module
 * only reads these documents; it never computes or writes metrics.
 */
export interface Analytics {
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
