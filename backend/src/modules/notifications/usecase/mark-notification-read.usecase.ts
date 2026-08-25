import type { Notification } from "../domain/entities/notification.entity.js";
import type { NotificationOwner, NotificationRepository } from "../domain/repository/notification.repository.js";
import type { GetNotificationUseCase } from "./get-notification.usecase.js";

/**
 * `PATCH /api/notifications/:notificationId/read` — "Mark a notification as
 * read."
 *
 * The frozen API table defines no un-read row, so this is a one-way transition.
 * It is idempotent: marking an already-read notification read is not an error
 * (nothing about the resource is wrong), but the document is left untouched so
 * its `updatedAt` still records when it was *actually* read rather than when it
 * was last clicked.
 */
export class MarkNotificationReadUseCase {
  public constructor(
    private readonly getNotification: Pick<GetNotificationUseCase, "execute">,
    private readonly notificationRepository: NotificationRepository
  ) {}

  public async execute(owner: NotificationOwner, notificationId: string): Promise<Notification> {
    // Throws 404 for a missing notification and for one owned by another user
    // or company — ownership is resolved before anything is written.
    const notification = await this.getNotification.execute(owner, notificationId);

    if (notification.isRead) {
      return notification;
    }

    const read: Notification = { ...notification, isRead: true, updatedAt: new Date().toISOString() };

    await this.notificationRepository.save(read);

    return read;
  }
}
