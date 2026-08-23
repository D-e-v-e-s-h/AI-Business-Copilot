import type { Analytics, AnalyticsMetric } from "../../../analytics/domain/entities/analytics.entity.js";

/**
 * The "Store Analytics" step of the Excalidraw Report Generation Flow, shaped
 * like `SaveAnalyticsSnapshotUseCase.execute`. Milestone 13's Analytics module
 * owns the collection; Reports writes through this port rather than reaching
 * for Firestore itself.
 */
export interface AnalyticsSnapshotWriterPort {
  execute(input: {
    companyId: string;
    applicationId: string;
    date: string;
    metrics: AnalyticsMetric[];
    aiSummary: string;
  }): Promise<Analytics>;
}
