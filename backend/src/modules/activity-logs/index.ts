import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreActivityLogRepository } from "../../infrastructure/firestore/repository/activity-log.repository.js";
import type { ActivityLogger } from "./domain/ports/activity-logger.js";
import type { ActivityLogRepository } from "./domain/repository/activity-log.repository.js";
import { GetActivityLogUseCase } from "./usecase/get-activity-log.usecase.js";
import { ListActivityLogsUseCase } from "./usecase/list-activity-logs.usecase.js";
import { RecordActivityUseCase } from "./usecase/record-activity.usecase.js";

let activityLogRepository: ActivityLogRepository | undefined;
let activityLogger: ActivityLogger | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so controllers and trigger sites can defer importing this file until a
 * request actually needs it — keeping Firestore wiring out of code paths that
 * inject fakes, matching modules/analytics/index.ts and modules/integrations/index.ts.
 */
const getActivityLogRepository = (): ActivityLogRepository => {
  activityLogRepository ??= new FirestoreActivityLogRepository(firestore);

  return activityLogRepository;
};

export const getListActivityLogsUseCase = (): ListActivityLogsUseCase =>
  new ListActivityLogsUseCase(getActivityLogRepository());

export const getGetActivityLogUseCase = (): GetActivityLogUseCase => new GetActivityLogUseCase(getActivityLogRepository());

/**
 * The internal write side (no REST route, no permission — the architecture
 * defines neither). Shared as a single instance because it is stateless and
 * every trigger site wants the same failure-isolated recorder; the modules that
 * emit activity wire it in through the `ActivityLogger` port, never by
 * importing the Firestore repository.
 */
export const getActivityLogger = (): ActivityLogger => {
  activityLogger ??= new RecordActivityUseCase(getActivityLogRepository());

  return activityLogger;
};
