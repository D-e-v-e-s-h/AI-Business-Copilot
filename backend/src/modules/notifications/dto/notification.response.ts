import type { Notification, NotificationType } from "../domain/entities/notification.entity.js";

/**
 * `companyId` and `userId` are deliberately omitted, following the Milestone 19
 * conversation/message DTOs rather than Milestone 20's activity-log DTO.
 *
 * The difference is who the resource is about. An activity log's `userId` is
 * *the audit subject* and a documented filter, so hiding it would make the
 * endpoint useless. A notification is always addressed to the caller
 * themselves — the ownership keys can only ever echo their own token back at
 * them, and Chapter 9 is explicit that Firestore documents are not exposed
 * directly.
 */
export interface NotificationResponse {
  notificationId: string;
  type: NotificationType;
  message: string;
  isRead: boolean;
  redirectPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export const toNotificationResponse = (notification: Notification): NotificationResponse => ({
  notificationId: notification.notificationId,
  type: notification.type,
  message: notification.message,
  isRead: notification.isRead,
  redirectPath: notification.redirectPath,
  createdAt: notification.createdAt,
  updatedAt: notification.updatedAt
});
