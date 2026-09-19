import type { ActivityLog } from "../../../modules/activity-logs/domain/entities/activity-log.entity.js";
import type {
  ActivityLogRepository,
  ListActivityLogsFilter,
  ListActivityLogsResult
} from "../../../modules/activity-logs/domain/repository/activity-log.repository.js";
import { toCreatedAtRange } from "../../../modules/activity-logs/domain/services/activity-log-range.service.js";

const ACTIVITY_LOGS_COLLECTION = "activity_logs";

export interface ActivityLogFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface ActivityLogFirestoreQuerySnapshot {
  docs: ReadonlyArray<ActivityLogFirestoreDocumentSnapshot>;
}

export interface ActivityLogFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<ActivityLogFirestoreDocumentSnapshot>;
}

export interface ActivityLogFirestoreAggregateQuery {
  get(): Promise<{ data(): { count: number } }>;
}

export interface ActivityLogFirestoreQuery {
  where(field: string, op: "==" | ">=" | "<=", value: unknown): ActivityLogFirestoreQuery;
  orderBy(field: string, direction: "asc" | "desc"): ActivityLogFirestoreQuery;
  offset(count: number): ActivityLogFirestoreQuery;
  limit(count: number): ActivityLogFirestoreQuery;
  count(): ActivityLogFirestoreAggregateQuery;
  get(): Promise<ActivityLogFirestoreQuerySnapshot>;
}

export interface ActivityLogFirestoreCollection extends ActivityLogFirestoreQuery {
  doc(id: string): ActivityLogFirestoreDocumentRef;
}

export interface ActivityLogFirestoreClient {
  collection(name: string): ActivityLogFirestoreCollection;
}

/**
 * Firestore-backed ActivityLogRepository over the `activity_logs` collection.
 *
 * Every filter the frozen query contract defines is pushed into the Firestore
 * query itself — including the date range, which is translated from calendar
 * dates to `createdAt` timestamp bounds first (see `toCreatedAtRange`). They
 * compose, matching the Excalidraw's "These can also be combined."
 *
 * `companyId` is the first `where` on both reads and is never optional, so
 * tenant isolation holds even if a caller passed no filters at all.
 *
 * Sorting (newest first) and pagination are done in memory, following the
 * established `FirestoreAnalyticsRepository` / `FirestoreIntegrationRepository`
 * pattern — the same narrow structural client interface, and no `orderBy`, so
 * no ordering-driven index is needed.
 *
 * The *filters*, however, do require composite indexes: combining the equality
 * filters with the `createdAt` range means Firestore raises
 * `FAILED_PRECONDITION` unless the index exists. Each of the eight reachable
 * equality combinations is declared in `firestore.indexes.json` and pinned by
 * `test/firestore-indexes.test.ts` (Milestone 23) — a new filter field here
 * needs a new index there.
 */
export class FirestoreActivityLogRepository implements ActivityLogRepository {
  public constructor(private readonly firestoreClient: ActivityLogFirestoreClient) {}

  public async save(activityLog: ActivityLog): Promise<void> {
    await this.firestoreClient.collection(ACTIVITY_LOGS_COLLECTION).doc(activityLog.activityLogId).set({ ...activityLog });
  }

  public async findById(companyId: string, activityLogId: string): Promise<ActivityLog | null> {
    const snapshot = await this.firestoreClient.collection(ACTIVITY_LOGS_COLLECTION).doc(activityLogId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    // A log belonging to another company reads as absent, so the use case's 404
    // is indistinguishable from "does not exist".
    if (!data || data.companyId !== companyId) {
      return null;
    }

    return this.toEntity(data);
  }

  public async listByCompany(companyId: string, filter: ListActivityLogsFilter): Promise<ListActivityLogsResult> {
    let query: ActivityLogFirestoreQuery = this.firestoreClient
      .collection(ACTIVITY_LOGS_COLLECTION)
      .where("companyId", "==", companyId);

    if (filter.userId) {
      query = query.where("userId", "==", filter.userId);
    }

    if (filter.action) {
      query = query.where("action", "==", filter.action);
    }

    if (filter.resource) {
      query = query.where("resource", "==", filter.resource);
    }

    const { fromTimestamp, toTimestamp } = toCreatedAtRange(filter.from, filter.to);

    if (fromTimestamp) {
      query = query.where("createdAt", ">=", fromTimestamp);
    }

    if (toTimestamp) {
      query = query.where("createdAt", "<=", toTimestamp);
    }

    // Milestone 30. The range and the ordering are both `createdAt`, so the
    // eight Milestone 23 indexes serve this unchanged — scanned in reverse for
    // the descending order, which also reverses the implicit `__name__` key and
    // so supplies the `activityLogId` tie-break.
    const total = (await query.count().get()).data().count;
    const snapshot = await query
      .orderBy("createdAt", "desc")
      .offset((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .get();

    const items = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    // Newest first: an audit reader wants the most recent activity on page 1.
    // `activityLogId` still breaks ties deterministically — it is the document
    // id, and Firestore appends `__name__` as an implicit final sort key in the
    // direction of the last explicit `orderBy`. Pagination therefore cannot
    // show or skip the same document twice when timestamps collide, exactly as
    // before, without the query naming the field.
    //
    // **"Deterministic" means stable, not meaningful, and the distinction
    // matters to callers** (Milestone 57). `createdAt` is an ISO string with
    // millisecond precision and `activityLogId` is a random UUIDv4, so two logs
    // written inside the same millisecond — which two steps of one business
    // flow routinely are — come back in an order decided by that random id.
    // One listing will not contradict itself and a pager will not skip a row,
    // but the order *between* same-millisecond entries is arbitrary and carries
    // no information: it is not write order and it is not causality. A caller
    // wanting one particular entry must select it by `action`/`resource` rather
    // than by position, which is what `activity-log-triggers.integration.test.ts`
    // does. Changing this would mean a different id scheme or an explicit
    // sequence, and both are architecture decisions rather than repository ones.
    return { items, total };
  }

  private toEntity(data: Record<string, unknown>): ActivityLog {
    return data as unknown as ActivityLog;
  }
}
