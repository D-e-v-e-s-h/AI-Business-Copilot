/**
 * Mirrors `NotificationResponse` from `/api/notifications`.
 *
 * `redirectPath` is a frontend route and is `null` for every trigger except
 * Report Generated, which carries `/reports` - the one destination the
 * architecture defines. Treat `null` as "not linkable", never as a default.
 */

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
