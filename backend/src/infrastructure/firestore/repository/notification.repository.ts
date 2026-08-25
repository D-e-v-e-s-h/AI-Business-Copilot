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

export interface NotificationFirestoreQuery {
  where(field: string, op: "==", value: unknown): NotificationFirestoreQuery;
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

  public async listByOwner(owner: NotificationOwner, filter: ListNotificationsFilter): Promise<ListNotificationsResult> {
    const owned = await this.ownedNotifications(owner);

    // Computed over every notification the owner has, before the isRead filter
    // is applied: a bell badge must read the same on the read and unread tabs.
    const unreadCount = owned.filter((notification) => !notification.isRead).length;

    const matching =
      filter.isRead === undefined ? owned : owned.filter((notification) => notification.isRead === filter.isRead);

    // Newest first — a notification list is read top-down and the most recent
    // one matters most. `notificationId` breaks ties deterministically so
    // pagination cannot show or skip the same document twice when timestamps
    // collide (the Milestone 19/20 ordering rule).
    matching.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.notificationId.localeCompare(a.notificationId));

    const total = matching.length;
    const start = (filter.page - 1) * filter.limit;

    return { items: matching.slice(start, start + filter.limit), total, unreadCount };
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

  /** Every notification of one owner. Both ownership keys are always applied. */
  private async ownedNotifications(owner: NotificationOwner): Promise<Notification[]> {
    const snapshot = await this.firestoreClient
      .collection(NOTIFICATIONS_COLLECTION)
      .where("companyId", "==", owner.companyId)
      .where("userId", "==", owner.userId)
      .get();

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
