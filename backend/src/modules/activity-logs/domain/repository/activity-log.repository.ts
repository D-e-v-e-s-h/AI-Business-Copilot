import type { ActivityAction, ActivityLog, ActivityResource } from "../entities/activity-log.entity.js";

/**
 * The frozen query contract (Architecture_Design.excalidraw, "Query
 * Parameters"): by user, by action, by resource, by date range, with
 * pagination — "These can also be combined." Every filter is optional and they
 * compose, so the repository applies whichever are present.
 *
 * `from`/`to` are calendar dates (YYYY-MM-DD); the repository converts them to
 * `createdAt` bounds through `toCreatedAtRange`.
 */
export type ListActivityLogsFilter = {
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
};

export interface ActivityLogRepository {
  /**
   * The only write. There is no REST endpoint behind it — the Excalidraw's
   * ACTIVITY LOGS APIs table defines two read endpoints and nothing else, and
   * the trigger table shows logs being created by business operations rather
   * than by a client. Mirrors how Tool Registry (M10), Tool Execution (M14) and
   * report generation (M15) stay internal.
   */
  save(activityLog: ActivityLog): Promise<void>;
  /** Company-scoped: a log belonging to another company reads as absent. */
  findById(companyId: string, activityLogId: string): Promise<ActivityLog | null>;
  listByCompany(companyId: string, filter: ListActivityLogsFilter): Promise<ListActivityLogsResult>;
}
