import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreAnalyticsRepository } from "../../infrastructure/firestore/repository/analytics.repository.js";
import type { AnalyticsRepository } from "./domain/repository/analytics.repository.js";
import { GetAnalyticsUseCase } from "./usecase/get-analytics.usecase.js";
import { ListAnalyticsForApplicationUseCase } from "./usecase/list-analytics-for-application.usecase.js";
import { ListAnalyticsUseCase } from "./usecase/list-analytics.usecase.js";
import { SaveAnalyticsSnapshotUseCase } from "./usecase/save-analytics-snapshot.usecase.js";

let analyticsRepository: AnalyticsRepository | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so controllers can defer importing this file until a request actually
 * needs it — keeping Firestore wiring out of code paths that inject fakes
 * (tests always pass their own use case instances), matching the pattern used
 * by modules/integrations/index.ts and modules/chat/index.ts.
 */
const getAnalyticsRepository = (): AnalyticsRepository => {
  analyticsRepository ??= new FirestoreAnalyticsRepository(firestore);

  return analyticsRepository;
};

export const getListAnalyticsUseCase = (): ListAnalyticsUseCase => new ListAnalyticsUseCase(getAnalyticsRepository());

export const getGetAnalyticsUseCase = (): GetAnalyticsUseCase => new GetAnalyticsUseCase(getAnalyticsRepository());

export const getListAnalyticsForApplicationUseCase = (): ListAnalyticsForApplicationUseCase =>
  new ListAnalyticsForApplicationUseCase(getAnalyticsRepository());

/**
 * Internal (no REST route): the Reports module's "Store Analytics" step calls
 * this, matching how tool execution is exposed from modules/ai/tools/index.ts.
 */
export const getSaveAnalyticsSnapshotUseCase = (): SaveAnalyticsSnapshotUseCase =>
  new SaveAnalyticsSnapshotUseCase(getAnalyticsRepository());
