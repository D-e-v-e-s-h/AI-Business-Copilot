import { randomUUID } from "node:crypto";

import type { Analytics, AnalyticsMetric } from "../domain/entities/analytics.entity.js";
import type { AnalyticsRepository } from "../domain/repository/analytics.repository.js";

export type SaveAnalyticsSnapshotInput = {
  companyId: string;
  applicationId: string;
  /** YYYY-MM-DD — one analytics document represents one date. */
  date: string;
  metrics: AnalyticsMetric[];
  aiSummary: string;
};

/**
 * The "Store Analytics" step of the Report Generation Flow. The Reports module
 * supplies already-computed metrics and the AI summary; this use case only
 * assembles and persists the document, keeping Analytics free of report logic.
 *
 * The snapshot is idempotent per application + date: Architecture_Design.
 * excalidraw states "Each document represents analytics for one date", so
 * re-running generation for the same day updates that day's document rather
 * than creating a duplicate the read APIs would return twice. The existing
 * `analyticsId` and `createdAt` are preserved and only `updatedAt` moves,
 * matching how Milestone 8 updates an Integration in place.
 *
 * The lookup is company- *and* application-scoped, so one company's re-run can
 * never overwrite another company's snapshot for the same date.
 *
 * `status` is "COMPLETED", the value used by the Architecture_Design.excalidraw
 * example document — no status enum is defined for this collection.
 */
export class SaveAnalyticsSnapshotUseCase {
  public constructor(private readonly analyticsRepository: AnalyticsRepository) {}

  public async execute(input: SaveAnalyticsSnapshotInput): Promise<Analytics> {
    const existing = await this.analyticsRepository.findByApplicationAndDate(
      input.companyId,
      input.applicationId,
      input.date
    );

    const now = new Date().toISOString();

    const analytics: Analytics = {
      analyticsId: existing?.analyticsId ?? randomUUID(),
      companyId: input.companyId,
      applicationId: input.applicationId,
      date: input.date,
      metrics: input.metrics,
      aiSummary: input.aiSummary,
      status: "COMPLETED",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    await this.analyticsRepository.save(analytics);

    return analytics;
  }
}
