/**
 * Mirrors `NotificationResponse` from `/api/notifications`.
 *
 * `redirectPath` is a frontend route and is `null` for every trigger except
 * Report Generated, which carries `/reports` - the one destination the
 * architecture defines. Treat `null` as "not linkable", never as a default.
 */

import type { ApiPaginatedResponse } from "./api";

export const NOTIFICATION_TYPES = ["SUCCESS", "FAILURE"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface Notification {
  notificationId: string;
  type: NotificationType;
  message: string;
  isRead: boolean;
  redirectPath: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * `GET /api/notifications`.
 *
 * `unreadCount` sits deliberately *outside* `pagination`: it counts the
 * caller's whole collection rather than the page, so it does not move as the
 * reader pages or switches the `isRead` filter. That is exactly what makes it
 * usable as a count - and why this route is read in the client's `envelope`
 * mode, since unwrapping to `data` would discard it along with `pagination`.
 */
export interface NotificationListResponse extends ApiPaginatedResponse<Notification> {
  unreadCount: number;
}

/**
 * `PATCH /api/notifications/read-all` and `DELETE /api/notifications`.
 *
 * Both act on the caller's entire collection - never on the filtered page - and
 * both report what they actually touched, which is the number to show the user
 * rather than one this frontend computed. A caller with nothing to do gets a
 * successful zero, not an error.
 */
export interface MarkAllNotificationsReadResult {
  updatedCount: number;
}

export interface DeleteAllNotificationsResult {
  deletedCount: number;
}
