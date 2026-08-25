import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { ActivityLog } from "../domain/entities/activity-log.entity.js";
import type { ActivityLogRepository } from "../domain/repository/activity-log.repository.js";

/**
 * `GET /api/activity-logs/:activityLogId`. A log that does not exist and one
 * belonging to another company produce an identical 404, so a caller cannot
 * probe the two apart — the same shape Milestone 8 established for a
 * cross-company integration.
 */
export class GetActivityLogUseCase {
  public constructor(private readonly activityLogRepository: ActivityLogRepository) {}

  public async execute(companyId: string, activityLogId: string): Promise<ActivityLog> {
    const activityLog = await this.activityLogRepository.findById(companyId, activityLogId);

    if (!activityLog) {
      throw new AppError("Activity log not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return activityLog;
  }
}
