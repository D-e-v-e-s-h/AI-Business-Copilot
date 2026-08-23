export interface AnalyticsMetric {
  key: string;
  label: string;
  value: number;
}

/**
 * Analytics entity (Architecture_Design.excalidraw "analytics" collection).
 * Each document is a pre-calculated snapshot of business metrics for one
 * company/application/date ("Think of it as a snapshot of the business at a
 * particular time"), produced by the Reports pipeline's "Store Analytics" step
 * (Milestone 15). This module reads these documents and persists the snapshot
 * the Reports module hands it; it never computes metrics itself.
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
