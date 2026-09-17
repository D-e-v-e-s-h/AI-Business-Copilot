import type {
  DeleteAllNotificationsResult,
  ListNotificationsQuery,
  MarkAllNotificationsReadResult,
  Notification,
  NotificationListResponse
} from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Notification APIs - the six routes the backend
 * already exposes, and nothing more. No endpoint is invented here.
 *
 * There is deliberately no create: the backend's trigger table is labelled
 * "Internal (Not Exposed)", so notifications are written by business operations
 * through the internal `Notifier` port, never by a client.
 *
 * Nothing here sends a `userId` or a `companyId`, and no method accepts one.
 * Every route is scoped to the caller by the backend from the verified token -
 * "for the logged-in user" - so an ownership parameter would be both
 * unnecessary and unhonoured.
 */

const BASE_PATH = "/api/notifications";

const notificationPath = (notificationId: string): string => `${BASE_PATH}/${encodeURIComponent(notificationId)}`;

export interface NotificationsApi {
  /**
   * The caller's notifications, filtered by read state and paged.
   *
   * `envelope` mode, because this response carries two things a caller needs
   * and `data` alone would discard: the `pagination` block the pager renders
   * from, and the top-level `unreadCount`.
   */
  list(query?: ListNotificationsQuery): Promise<NotificationListResponse>;
  /** 404 `NOT_FOUND` for an unknown id, and for another user's - they are indistinguishable by design. */
  get(notificationId: string): Promise<Notification>;
  /** Returns the updated notification. Marking an already-read one is not an error. */
  markRead(notificationId: string): Promise<Notification>;
  /**
   * Every unread notification the caller owns - **not** the page, and not
   * whatever the `isRead` filter currently shows. Takes no parameters at all;
   * its scope is the token.
   */
  markAllRead(): Promise<MarkAllNotificationsReadResult>;
  /** Returns the deleted notification. A hard delete, like `removeAll`. */
  remove(notificationId: string): Promise<Notification>;
  /**
   * Clears the caller's entire collection. A **hard** delete - the documents are
   * removed, not flagged - and, like `markAllRead`, unaffected by any filter.
   */
  removeAll(): Promise<DeleteAllNotificationsResult>;
}

export const createNotificationsApi = (client: ApiClient): NotificationsApi => ({
  list: async (query = {}) =>
    client.request<NotificationListResponse>(BASE_PATH, {
      expect: "envelope",
      query: {
        // Undefined is dropped by the client, so "any" sends no parameter at
        // all rather than an empty one the strict backend DTO would reject.
        // `false` is not undefined and survives as `isRead=false`, which is the
        // read-only filter - it must never be mistaken for an absent filter.
        isRead: query.isRead,
        page: query.page,
        limit: query.limit
      }
    }),

  get: async (notificationId) => client.request<Notification>(notificationPath(notificationId)),

  markRead: async (notificationId) =>
    client.request<Notification>(`${notificationPath(notificationId)}/read`, { method: "PATCH" }),

  // A literal path, and the id-bearing routes encode their segment, so no
  // notificationId can ever be routed onto this collection-wide operation.
  markAllRead: async () =>
    client.request<MarkAllNotificationsReadResult>(`${BASE_PATH}/read-all`, { method: "PATCH" }),

  remove: async (notificationId) => client.request<Notification>(notificationPath(notificationId), { method: "DELETE" }),

  removeAll: async () => client.request<DeleteAllNotificationsResult>(BASE_PATH, { method: "DELETE" })
});
