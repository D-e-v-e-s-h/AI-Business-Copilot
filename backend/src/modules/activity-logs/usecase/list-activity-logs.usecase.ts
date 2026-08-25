import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { ActivityAction, ActivityLog, ActivityResource } from "../domain/entities/activity-log.entity.js";
import type { ActivityLogRepository } from "../domain/repository/activity-log.repository.js";
import { isValidDateRange } from "../domain/services/activity-log-range.service.js";

export type ListActivityLogsInput = {
  /** Always from the verified JWT (decision D6) — never from the request. */
  companyId: string;
  userId?: string;
  action?: ActivityAction;
  resource?: ActivityResource;
  from?: string;
  to?: string;
  page: number;
  limit: number;
};

export type ListActivityLogsResult = {
  items: ActivityLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * `GET /api/activity-logs` — the Excalidraw's "Get all activity logs (supports
 * filtering and pagination)".
 *
 * The `userId` filter narrows *within* the caller's company; it never widens
 * scope. `companyId` is applied by the repository on every read, so a filter
 * naming a user in another company matches nothing rather than leaking.
 */
export class ListActivityLogsUseCase {
  public constructor(private readonly activityLogRepository: ActivityLogRepository) {}

  public async execute(input: ListActivityLogsInput): Promise<ListActivityLogsResult> {
    if (!isValidDateRange(input.from, input.to)) {
      throw new AppError("Validation failed", 400, ERROR_CODES.VALIDATION_ERROR, {
        "query.from": "from must be earlier than or equal to to"
      });
    }

    const { items, total } = await this.activityLogRepository.listByCompany(input.companyId, {
      userId: input.userId,
      action: input.action,
      resource: input.resource,
      from: input.from,
      to: input.to,
      page: input.page,
      limit: input.limit
    });

    return {
      items,
      total,
      page: input.page,
      limit: input.limit,
      totalPages: Math.ceil(total / input.limit)
    };
  }
}
