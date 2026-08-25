import type { NotificationOwner, NotificationRepository } from "../domain/repository/notification.repository.js";

export type MarkAllNotificationsReadResult = {
  updatedCount: number;
};

/**
 * `PATCH /api/notifications/read-all` — "Mark all notifications as read."
 *
 * Bounded to the authenticated owner by the repository, so "all" can only ever
 * mean this user's own notifications. A user with nothing unread gets a
 * successful `updatedCount: 0` rather than a 404: the operation is about the
 * caller's own collection, which always exists even when it is empty.
 */
export class MarkAllNotificationsReadUseCase {
  public constructor(private readonly notificationRepository: NotificationRepository) {}

  public async execute(owner: NotificationOwner): Promise<MarkAllNotificationsReadResult> {
    const updatedCount = await this.notificationRepository.markAllRead(owner, new Date().toISOString());

    return { updatedCount };
  }
}
