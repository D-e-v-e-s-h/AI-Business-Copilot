/**
 * Mirrors `AnalyticsResponse` from `/api/analytics`. Analytics documents are
 * written by the scheduled reporting pipeline; the API is read-only, and there
 * is deliberately no create/update/delete endpoint.
 *
 * `status` is an untyped string because the architecture defines no enum for it.
 */

export interface AnalyticsMetric {
  key: string;
  label: string;
  value: number;
}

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
