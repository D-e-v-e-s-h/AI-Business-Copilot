import type { Analytics } from "../../../modules/analytics/domain/entities/analytics.entity.js";
import type {
  AnalyticsRepository,
  ListAnalyticsFilter,
  ListAnalyticsForApplicationFilter,
  ListAnalyticsResult
} from "../../../modules/analytics/domain/repository/analytics.repository.js";

const ANALYTICS_COLLECTION = "analytics";

export interface AnalyticsFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface AnalyticsFirestoreQuerySnapshot {
  docs: ReadonlyArray<AnalyticsFirestoreDocumentSnapshot>;
}

export interface AnalyticsFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<AnalyticsFirestoreDocumentSnapshot>;
}

export interface AnalyticsFirestoreQuery {
  where(field: string, op: "==" | ">=" | "<=", value: unknown): AnalyticsFirestoreQuery;
  get(): Promise<AnalyticsFirestoreQuerySnapshot>;
}

export interface AnalyticsFirestoreCollection extends AnalyticsFirestoreQuery {
  doc(id: string): AnalyticsFirestoreDocumentRef;
}

export interface AnalyticsFirestoreClient {
  collection(name: string): AnalyticsFirestoreCollection;
}

/**
 * Firestore-backed AnalyticsRepository. `save` persists the snapshot produced by
 * the Reports pipeline's "Store Analytics" step; the reads are unchanged from
 * Milestone 13. Pagination/sorting/date-range filtering for listByCompany is
 * done in memory, matching FirestoreIntegrationRepository's established pattern
 * for the expected (small) number of documents per company.
 *
 * `listByApplication` combines equality filters with a range on `date`, which
 * Firestore cannot serve without a composite index — it is declared in
 * `firestore.indexes.json` and pinned by `test/firestore-indexes.test.ts`
 * (Milestone 23).
 */
export class FirestoreAnalyticsRepository implements AnalyticsRepository {
  public constructor(private readonly firestoreClient: AnalyticsFirestoreClient) {}

  public async save(analytics: Analytics): Promise<void> {
    await this.firestoreClient.collection(ANALYTICS_COLLECTION).doc(analytics.analyticsId).set({ ...analytics });
  }

  public async findByApplicationAndDate(
    companyId: string,
    applicationId: string,
    date: string
  ): Promise<Analytics | null> {
    const snapshot = await this.firestoreClient
      .collection(ANALYTICS_COLLECTION)
      .where("companyId", "==", companyId)
      .where("applicationId", "==", applicationId)
      .where("date", "==", date)
      .get();

    const data = snapshot.docs[0]?.data();

    return data ? this.toEntity(data) : null;
  }

  public async findById(companyId: string, analyticsId: string): Promise<Analytics | null> {
    const snapshot = await this.firestoreClient.collection(ANALYTICS_COLLECTION).doc(analyticsId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    if (!data || data.companyId !== companyId) {
      return null;
    }

    return this.toEntity(data);
  }

  public async listByCompany(companyId: string, filter: ListAnalyticsFilter): Promise<ListAnalyticsResult> {
    const snapshot = await this.firestoreClient.collection(ANALYTICS_COLLECTION).where("companyId", "==", companyId).get();
    const entities = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    entities.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

    const total = entities.length;
    const start = (filter.page - 1) * filter.limit;

    return { items: entities.slice(start, start + filter.limit), total };
  }

  public async listByApplication(
    companyId: string,
    applicationId: string,
    filter: ListAnalyticsForApplicationFilter
  ): Promise<Analytics[]> {
    let query = this.firestoreClient
      .collection(ANALYTICS_COLLECTION)
      .where("companyId", "==", companyId)
      .where("applicationId", "==", applicationId);

    if (filter.from) {
      query = query.where("date", ">=", filter.from);
    }

    if (filter.to) {
      query = query.where("date", "<=", filter.to);
    }

    const snapshot = await query.get();
    const entities = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    entities.sort((a, b) => b.date.localeCompare(a.date));

    return entities.slice(0, filter.limit);
  }

  private toEntity(data: Record<string, unknown>): Analytics {
    return data as unknown as Analytics;
  }
}
