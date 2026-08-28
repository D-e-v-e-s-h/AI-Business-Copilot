import type { Notification } from "../../../modules/notifications/domain/entities/notification.entity.js";
import type {
  ListNotificationsFilter,
  ListNotificationsResult,
  NotificationOwner,
  NotificationRepository
} from "../../../modules/notifications/domain/repository/notification.repository.js";

const NOTIFICATIONS_COLLECTION = "notifications";

/**
 * How many documents a bulk operation (`markAllRead`, `deleteAll`) touches at
 * once. The two bulk endpoints are unbounded by nature — a user who never
 * cleared their notifications could have thousands — so the writes are issued
 * in fixed-size chunks rather than one unbounded `Promise.all`, which would
 * open as many concurrent Firestore requests as the user happens to have
 * documents. Bounded by construction, the same reasoning behind Milestone 15's
 * exactly-four concurrent section calls and Milestone 16's capped worker
 * concurrency.
 */
const BULK_WRITE_CHUNK_SIZE = 50;

export interface NotificationFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface NotificationFirestoreQuerySnapshot {
  docs: ReadonlyArray<NotificationFirestoreDocumentSnapshot>;
}

export interface NotificationFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<NotificationFirestoreDocumentSnapshot>;
  /** Hard delete (decision D6) — the one repository in this directory that needs it. */
  delete(): Promise<unknown>;
}

export interface NotificationFirestoreAggregateQuery {
  get(): Promise<{ data(): { count: number } }>;
}

export interface NotificationFirestoreQuery {
  where(field: string, op: "==", value: unknown): NotificationFirestoreQuery;
  orderBy(field: string, direction: "asc" | "desc"): NotificationFirestoreQuery;
  offset(count: number): NotificationFirestoreQuery;
  limit(count: number): NotificationFirestoreQuery;
  count(): NotificationFirestoreAggregateQuery;
  get(): Promise<NotificationFirestoreQuerySnapshot>;
}

export interface NotificationFirestoreCollection extends NotificationFirestoreQuery {
  doc(id: string): NotificationFirestoreDocumentRef;
}

export interface NotificationFirestoreClient {
  collection(name: string): NotificationFirestoreCollection;
}

/**
 * Firestore-backed NotificationRepository over the frozen `notifications`
 * collection. Follows the established pattern of the other repositories in this
 * directory: a narrow structural client interface (only `"=="` is needed),
 * with sorting and pagination done in memory for the expected number of
 * notifications per user — the same trade-off `FirestoreConversationRepository`
 * and `FirestoreActivityLogRepository` already make, and it introduces no
 * composite index requirement.
 *
 * Ownership (companyId + userId) is applied here, not only in the use cases, so
 * no read, update or delete path can reach another user's notification.
 */
export class FirestoreNotificationRepository implements NotificationRepository {
  public constructor(private readonly firestoreClient: NotificationFirestoreClient) {}

  public async save(notification: Notification): Promise<void> {
    await this.firestoreClient.collection(NOTIFICATIONS_COLLECTION).doc(notification.notificationId).set({ ...notification });
  }

  public async findById(owner: NotificationOwner, notificationId: string): Promise<Notification | null> {
    const snapshot = await this.firestoreClient.collection(NOTIFICATIONS_COLLECTION).doc(notificationId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    // Another user's or another company's notification reads as absent, so the
    // use case's 404 is indistinguishable from "does not exist".
    if (!data || data.companyId !== owner.companyId || data.userId !== owner.userId) {
      return null;
    }

    return this.toEntity(data);
  }

  /**
   * Milestone 30. Three Firestore queries rather than one whole-collection read:
   * the page itself, a `count()` for `total`, and a second `count()` for
   * `unreadCount`.
   *
   * The second count is not redundant. `unreadCount` is computed over every
   * notification the owner has, *independently* of the `isRead` filter — a bell
   * badge must read the same on the read and the unread tab — so it cannot be
   * derived from the filtered `total`.
   *
   * Newest first. `notificationId` still breaks ties: it is the document id, and
   * Firestore appends `__name__` in the direction of the last explicit
   * `orderBy`, which is descending here.
   */
  public async listByOwner(owner: NotificationOwner, filter: ListNotificationsFilter): Promise<ListNotificationsResult> {
    const owned = this.ownedQuery(owner);
    const matching = filter.isRead === undefined ? owned : owned.where("isRead", "==", filter.isRead);

    const [total, unreadCount] = await Promise.all([
      matching.count().get().then((aggregate) => aggregate.data().count),
      owned
        .where("isRead", "==", false)
        .count()
        .get()
        .then((aggregate) => aggregate.data().count)
    ]);

    const snapshot = await matching
      .orderBy("createdAt", "desc")
      .offset((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .get();

    const items = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    return { items, total, unreadCount };
  }

  public async markAllRead(owner: NotificationOwner, updatedAt: string): Promise<number> {
    const unread = (await this.ownedNotifications(owner)).filter((notification) => !notification.isRead);

    await this.inChunks(unread, async (notification) => {
      await this.save({ ...notification, isRead: true, updatedAt });
    });

    return unread.length;
  }

  public async deleteById(owner: NotificationOwner, notificationId: string): Promise<boolean> {
    // Ownership is re-resolved here rather than trusted from the caller, so a
    // future caller that skipped the use case still cannot delete across users.
    const notification = await this.findById(owner, notificationId);

    if (!notification) {
      return false;
    }

    await this.firestoreClient.collection(NOTIFICATIONS_COLLECTION).doc(notificationId).delete();

    return true;
  }

  public async deleteAll(owner: NotificationOwner): Promise<number> {
    const owned = await this.ownedNotifications(owner);

    await this.inChunks(owned, async (notification) => {
      await this.firestoreClient.collection(NOTIFICATIONS_COLLECTION).doc(notification.notificationId).delete();
    });

    return owned.length;
  }

  /**
   * The ownership-scoped query every owner read starts from. Both ownership
   * keys are always applied.
   */
  private ownedQuery(owner: NotificationOwner): NotificationFirestoreQuery {
    return this.firestoreClient
      .collection(NOTIFICATIONS_COLLECTION)
      .where("companyId", "==", owner.companyId)
      .where("userId", "==", owner.userId);
  }

  /**
   * Every notification of one owner, materialised.
   *
   * Still whole-set reads, and deliberately so: both remaining callers are the
   * bulk write paths (`markAllRead`, `deleteAll`), which by definition touch
   * every one of the owner's documents. Milestone 30 removed the whole-set read
   * from the *listing* path, which is the one that grew without bound.
   */
  private async ownedNotifications(owner: NotificationOwner): Promise<Notification[]> {
    const snapshot = await this.ownedQuery(owner).get();

    return snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));
  }

  private async inChunks(
    notifications: readonly Notification[],
    operation: (notification: Notification) => Promise<void>
  ): Promise<void> {
    for (let index = 0; index < notifications.length; index += BULK_WRITE_CHUNK_SIZE) {
      await Promise.all(notifications.slice(index, index + BULK_WRITE_CHUNK_SIZE).map(operation));
    }
  }

  private toEntity(data: Record<string, unknown>): Notification {
    return data as unknown as Notification;
  }
}
