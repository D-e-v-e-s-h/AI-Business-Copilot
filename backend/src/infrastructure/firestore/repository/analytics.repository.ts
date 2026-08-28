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

export interface AnalyticsFirestoreAggregateQuery {
  get(): Promise<{ data(): { count: number } }>;
}

export interface AnalyticsFirestoreQuery {
  where(field: string, op: "==" | ">=" | "<=", value: unknown): AnalyticsFirestoreQuery;
  orderBy(field: string, direction: "asc" | "desc"): AnalyticsFirestoreQuery;
  offset(count: number): AnalyticsFirestoreQuery;
  limit(count: number): AnalyticsFirestoreQuery;
  count(): AnalyticsFirestoreAggregateQuery;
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
 * Milestone 13, with ordering, pagination and counting pushed into Firestore
 * by Milestone 30 — this repository no longer reads a company's whole analytics
 * history to answer for one page of it.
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

  /**
   * Milestone 30. `companyId` equality only — the frozen `?page=&limit=`
   * contract defines no other filter for this row — with ordering, pagination
   * and the count pushed into Firestore.
   *
   * `date` descending then `createdAt` descending is the Milestone 13 ordering
   * unchanged. The implicit `__name__` key Firestore appends carries the same
   * direction, so ties break deterministically on `analyticsId` without the
   * query naming it.
   */
  public async listByCompany(companyId: string, filter: ListAnalyticsFilter): Promise<ListAnalyticsResult> {
    const scoped = this.firestoreClient.collection(ANALYTICS_COLLECTION).where("companyId", "==", companyId);

    const total = (await scoped.count().get()).data().count;
    const snapshot = await scoped
      .orderBy("date", "desc")
      .orderBy("createdAt", "desc")
      .offset((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .get();

    const items = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    return { items, total };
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

    // Milestone 30. The range and the ordering are the same field, so this
    // needs no new index: the Milestone 23 `companyId + applicationId + date`
    // index serves it, scanned in reverse for the descending order.
    //
    // There is deliberately no `offset` or `count()` here. The frozen contract
    // for this row is `?from=&to=&limit=` — it returns an array, not a page,
    // and has no `total`.
    const snapshot = await query.orderBy("date", "desc").limit(filter.limit).get();

    return snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));
  }

  private toEntity(data: Record<string, unknown>): Analytics {
    return data as unknown as Analytics;
  }
}
