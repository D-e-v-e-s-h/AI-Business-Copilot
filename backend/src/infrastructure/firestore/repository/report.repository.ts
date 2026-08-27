import type { StoredReport } from "../../../modules/reports/domain/entities/stored-report.entity.js";
import type {
  ListReportsFilter,
  ListReportsResult,
  ReportRepository
} from "../../../modules/reports/domain/repository/report.repository.js";
import { selectStoredReports } from "../../../modules/reports/domain/services/report-listing.service.js";

const REPORTS_COLLECTION = "reports";

export interface ReportFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface ReportFirestoreQuerySnapshot {
  docs: ReadonlyArray<ReportFirestoreDocumentSnapshot>;
}

export interface ReportFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<ReportFirestoreDocumentSnapshot>;
}

export interface ReportFirestoreQuery {
  where(field: string, op: "==", value: unknown): ReportFirestoreQuery;
  get(): Promise<ReportFirestoreQuerySnapshot>;
}

export interface ReportFirestoreCollection extends ReportFirestoreQuery {
  doc(id: string): ReportFirestoreDocumentRef;
}

export interface ReportFirestoreClient {
  collection(name: string): ReportFirestoreCollection;
}

/** Firestore hands `expiresAt` back as a Timestamp; the fake hands back a Date. */
const toDate = (value: unknown): Date => {
  if (value instanceof Date) {
    return value;
  }

  if (typeof value === "object" && value !== null && typeof (value as { toDate?: unknown }).toDate === "function") {
    return (value as { toDate(): Date }).toDate();
  }

  // A hand-written or legacy document. Parsing rather than throwing keeps one
  // malformed row from failing the whole page; an unparseable value becomes an
  // invalid Date, which `isStoredReportExpired` treats as expired and hides.
  return new Date(String(value));
};

/**
 * Firestore-backed `ReportRepository` over the frozen `reports` collection
 * (Architecture_Design.excalidraw Collection 10).
 *
 * Following the established narrow structural client pattern, only `"=="` is
 * declared — so this repository *cannot* issue a range filter and therefore
 * introduces no composite index requirement. That is the approved Milestone 27
 * decision made structural rather than merely intended, and
 * `test/firestore-indexes.test.ts` asserts both halves of it.
 *
 * Everything the frozen query contract asks for beyond equality — the
 * `from`/`to` report-date range, the expiry exclusion, `reportDate` descending
 * ordering and pagination — is applied in memory by
 * `selectStoredReports`, matching what `FirestoreAnalyticsRepository.listByCompany`
 * and seven other repositories already do. The volume supports it: 90-day
 * retention caps a company at about one document per application per day.
 *
 * `findById` reads by document id rather than querying, so the per-report
 * lookup costs no index at all; `companyId` is still re-checked on the loaded
 * document, so tenant isolation never rests on the id derivation being
 * injective (the Milestone 25 `findByUser` precedent).
 */
export class FirestoreReportRepository implements ReportRepository {
  public constructor(private readonly firestoreClient: ReportFirestoreClient) {}

  public async save(report: StoredReport): Promise<void> {
    // `set` on the deterministic id, never `add`: a retried job must converge
    // on this one document instead of creating a second one.
    await this.firestoreClient.collection(REPORTS_COLLECTION).doc(report.reportId).set({ ...report });
  }

  public async findById(companyId: string, reportId: string): Promise<StoredReport | null> {
    const snapshot = await this.firestoreClient.collection(REPORTS_COLLECTION).doc(reportId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    if (!data || data.companyId !== companyId) {
      return null;
    }

    return this.toEntity(data);
  }

  public async listByCompany(companyId: string, filter: ListReportsFilter): Promise<ListReportsResult> {
    let query: ReportFirestoreQuery = this.firestoreClient
      .collection(REPORTS_COLLECTION)
      .where("companyId", "==", companyId);

    // The only other filter Firestore performs, and it is still equality.
    if (filter.applicationId !== undefined) {
      query = query.where("applicationId", "==", filter.applicationId);
    }

    const snapshot = await query.get();
    const reports = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    return selectStoredReports(reports, filter);
  }

  private toEntity(data: Record<string, unknown>): StoredReport {
    return { ...(data as unknown as StoredReport), expiresAt: toDate(data.expiresAt) };
  }
}
