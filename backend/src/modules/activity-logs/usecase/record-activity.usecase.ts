import { randomUUID } from "node:crypto";

import { logger, toErrorMessage } from "../../../config/logger.js";

import type { ActivityLog } from "../domain/entities/activity-log.entity.js";
import type { ActivityLogger, ActivityLogRecord } from "../domain/ports/activity-logger.js";
import type { ActivityLogRepository } from "../domain/repository/activity-log.repository.js";
import { sanitizeActivityMetadata } from "../domain/services/activity-metadata.service.js";

/**
 * The single implementation of the internal `ActivityLogger` port, and the one
 * place Milestone 20's decision D5 lives: **activity logging is synchronous
 * best-effort and can never fail the originating business operation.**
 *
 * Centralising the guarantee here rather than at each call site is the point.
 * Six trigger sites each wrapping their own `try`/`catch` would be six chances
 * to get it wrong, and a seventh trigger added later would start out unguarded.
 * Because `record` resolves unconditionally, a caller cannot accidentally make
 * an audit write load-bearing even by awaiting it.
 *
 * A failure is still surfaced — an audit trail that silently stops recording is
 * worse than one that visibly fails — but only through the existing `console`
 * mechanism, and only as identifiers plus `error.message`, matching the
 * log-safety rule the Milestone 17 audit checked across every logging site.
 */
export class RecordActivityUseCase implements ActivityLogger {
  public constructor(private readonly activityLogRepository: ActivityLogRepository) {}

  public async record(entry: ActivityLogRecord): Promise<void> {
    try {
      const activityLog: ActivityLog = {
        activityLogId: randomUUID(),
        companyId: entry.companyId,
        userId: entry.userId,
        action: entry.action,
        resource: entry.resource,
        resourceId: entry.resourceId,
        status: entry.status ?? "SUCCESS",
        metadata: sanitizeActivityMetadata(entry.metadata),
        createdAt: new Date().toISOString()
      };

      await this.activityLogRepository.save(activityLog);
    } catch (error) {
      // Identifiers and a message only: never the metadata, which — although
      // sanitized — is still customer context that does not belong in logs.
      logger.error("Failed to record activity log.", {
        companyId: entry.companyId,
        action: entry.action,
        resource: entry.resource,
        resourceId: entry.resourceId,
        errorMessage: toErrorMessage(error)
      });
    }
  }
}
