import type { Notification } from "../entities/notification.entity.js";

/**
 * Every notification read and write is scoped by company *and* user:
 * notifications are user-owned, so one user of a company may never reach
 * another user's notification. Passing the owner into the repository (rather
 * than checking it in the use case only) keeps the isolation rule enforced at
 * the last layer before Firestore — the Milestone 19 `ConversationOwner`
 * precedent.
 */
export type NotificationOwner = {
  companyId: string;
  userId: string;
};

/**
 * The query contract for `GET /api/notifications` (decision D7). The Excalidraw
 * defines no query parameters for this row — unlike the ACTIVITY LOGS APIs,
 * which carry their own "Query Parameters" block — so Chapter 9 governs:
 * standard `page`/`limit`, and "each module defines its own allowed query
 * parameters through Zod". `isRead` is the one filter a notification list
 * genuinely needs.
 */
export type ListNotificationsFilter = {
  isRead?: boolean;
  page: number;
  limit: number;
};

export type ListNotificationsResult = {
  items: Notification[];
  /** Total matching the filter — what pagination is computed from. */
  total: number;
  /**
   * Unread notifications this owner has, computed over *all* of them rather
   * than the filtered page: a bell badge must read the same whether the client
   * is currently looking at the read or the unread tab.
   */
  unreadCount: number;
};

export interface NotificationRepository {
  /** Upsert — used for creation and for the mark-as-read transition. */
  save(notification: Notification): Promise<void>;

  /** Null when it does not exist or belongs to another owner. */
  findById(owner: NotificationOwner, notificationId: string): Promise<Notification | null>;

  listByOwner(owner: NotificationOwner, filter: ListNotificationsFilter): Promise<ListNotificationsResult>;

  /**
   * Marks every unread notification of this owner read, returning how many
   * changed. Already-read documents are left untouched so their `updatedAt`
   * still records when they were actually read.
   */
  markAllRead(owner: NotificationOwner, updatedAt: string): Promise<number>;

  /**
   * Hard delete (decision D6). Returns false when the notification does not
   * exist or belongs to another owner, so ownership is re-checked at the last
   * layer even though the use case has already resolved it.
   */
  deleteById(owner: NotificationOwner, notificationId: string): Promise<boolean>;

  /** Hard-deletes every notification of this owner, returning how many were removed. */
  deleteAll(owner: NotificationOwner): Promise<number>;
}
