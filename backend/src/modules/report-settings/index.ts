import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreReportSettingsRepository } from "../../infrastructure/firestore/repository/report-settings.repository.js";
import { getActivityLogger } from "../activity-logs/index.js";
import { getGetIntegrationUseCase } from "../integrations/index.js";
import type { ReportSettingsRepository } from "./domain/repository/report-settings.repository.js";
import { CreateReportSettingsUseCase } from "./usecase/create-report-settings.usecase.js";
import { GetReportSettingsUseCase } from "./usecase/get-report-settings.usecase.js";
import { ListActiveReportSettingsUseCase } from "./usecase/list-active-report-settings.usecase.js";
import { UpdateReportSettingsUseCase } from "./usecase/update-report-settings.usecase.js";

let reportSettingsRepository: ReportSettingsRepository | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so controllers can defer importing this file until a request actually
 * needs it — keeping Firestore wiring out of code paths that inject fakes,
 * matching modules/analytics/index.ts and modules/integrations/index.ts.
 */
const getReportSettingsRepository = (): ReportSettingsRepository => {
  reportSettingsRepository ??= new FirestoreReportSettingsRepository(firestore);

  return reportSettingsRepository;
};

export const getCreateReportSettingsUseCase = (): CreateReportSettingsUseCase =>
  new CreateReportSettingsUseCase(getReportSettingsRepository(), getGetIntegrationUseCase());

export const getGetReportSettingsUseCase = (): GetReportSettingsUseCase =>
  new GetReportSettingsUseCase(getReportSettingsRepository());

export const getUpdateReportSettingsUseCase = (): UpdateReportSettingsUseCase =>
  new UpdateReportSettingsUseCase(getReportSettingsRepository(), getActivityLogger());

/**
 * Internal-only (Milestone 16 scheduler). Not reachable from any route: no
 * controller imports it and the report-settings router exposes only the three
 * company-scoped endpoints defined by the architecture.
 */
export const getListActiveReportSettingsUseCase = (): ListActiveReportSettingsUseCase =>
  new ListActiveReportSettingsUseCase(getReportSettingsRepository());
