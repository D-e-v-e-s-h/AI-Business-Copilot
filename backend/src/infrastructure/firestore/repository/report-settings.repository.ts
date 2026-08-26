import type { ReportSettings } from "../../../modules/report-settings/domain/entities/report-settings.entity.js";
import type { ReportSettingsRepository } from "../../../modules/report-settings/domain/repository/report-settings.repository.js";

const REPORT_SETTINGS_COLLECTION = "report_settings";

export interface ReportSettingsFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface ReportSettingsFirestoreQuerySnapshot {
  docs: ReadonlyArray<ReportSettingsFirestoreDocumentSnapshot>;
}

export interface ReportSettingsFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<ReportSettingsFirestoreDocumentSnapshot>;
}

export interface ReportSettingsFirestoreQuery {
  where(field: string, op: "==", value: unknown): ReportSettingsFirestoreQuery;
  get(): Promise<ReportSettingsFirestoreQuerySnapshot>;
}

export interface ReportSettingsFirestoreCollection extends ReportSettingsFirestoreQuery {
  doc(id: string): ReportSettingsFirestoreDocumentRef;
}

export interface ReportSettingsFirestoreClient {
  collection(name: string): ReportSettingsFirestoreCollection;
}

/**
 * Firestore rejects `undefined` as a field value outright, so an absent
 * optional field has to be an absent *key*. `deliveryDestination` is the first
 * such field on this document (Milestone 26), and it is genuinely absent on
 * every settings document written before that milestone.
 */
const toDocument = (reportSettings: ReportSettings): Record<string, unknown> =>
  Object.fromEntries(Object.entries(reportSettings).filter(([, value]) => value !== undefined));

/**
 * Firestore-backed ReportSettingsRepository, following
 * FirestoreIntegrationRepository's narrow structural client interface so tests
 * can inject a fake without the Firebase SDK. Both reads are company-scoped:
 * a document belonging to another company is treated as absent.
 */
export class FirestoreReportSettingsRepository implements ReportSettingsRepository {
  public constructor(private readonly firestoreClient: ReportSettingsFirestoreClient) {}

  public async create(reportSettings: ReportSettings): Promise<void> {
    await this.firestoreClient
      .collection(REPORT_SETTINGS_COLLECTION)
      .doc(reportSettings.reportSettingId)
      .set(toDocument(reportSettings));
  }

  public async update(reportSettings: ReportSettings): Promise<void> {
    await this.firestoreClient
      .collection(REPORT_SETTINGS_COLLECTION)
      .doc(reportSettings.reportSettingId)
      .set(toDocument(reportSettings));
  }

  public async findById(companyId: string, reportSettingId: string): Promise<ReportSettings | null> {
    const snapshot = await this.firestoreClient.collection(REPORT_SETTINGS_COLLECTION).doc(reportSettingId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    if (!data || data.companyId !== companyId) {
      return null;
    }

    return data as unknown as ReportSettings;
  }

  public async findByApplication(companyId: string, applicationId: string): Promise<ReportSettings | null> {
    const snapshot = await this.firestoreClient
      .collection(REPORT_SETTINGS_COLLECTION)
      .where("companyId", "==", companyId)
      .where("applicationId", "==", applicationId)
      .get();

    const data = snapshot.docs[0]?.data();

    return data ? (data as unknown as ReportSettings) : null;
  }

  /**
   * The one query that is not company-scoped, for the Milestone 16 scheduler.
   * The filter is `isEnabled` only — "Get All Active Report Settings" — so a
   * disabled setting never leaves Firestore, and the returned documents keep
   * their own tenant identifiers for the scoped re-read the worker performs.
   */
  public async listEnabledAcrossCompanies(): Promise<ReportSettings[]> {
    const snapshot = await this.firestoreClient
      .collection(REPORT_SETTINGS_COLLECTION)
      .where("isEnabled", "==", true)
      .get();

    return snapshot.docs
      .map((document) => document.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => data as unknown as ReportSettings);
  }
}
