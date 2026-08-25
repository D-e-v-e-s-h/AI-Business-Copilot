import type { Notification } from "../domain/entities/notification.entity.js";
import type { NotificationOwner, NotificationRepository } from "../domain/repository/notification.repository.js";
import type { GetNotificationUseCase } from "./get-notification.usecase.js";

/**
 * `DELETE /api/notifications/:notificationId` — "Delete a specific
 * notification."
 *
 * Milestone 21 decision D6: this is a **hard delete**, unlike Milestone 19's
 * conversation delete. That difference is not a change of mind — the Excalidraw
 * says "Soft delete a conversation" explicitly and the `conversations`
 * collection has a `status` field to hold the DELETED state, while this row
 * says plainly "Delete a specific notification" and the `notifications`
 * collection has no status field at all. Soft-deleting here would mean adding a
 * field to a frozen collection.
 *
 * The deleted document is returned so the caller can render what it dismissed;
 * it no longer exists in Firestore by then.
 */
export class DeleteNotificationUseCase {
  public constructor(
    private readonly getNotification: Pick<GetNotificationUseCase, "execute">,
    private readonly notificationRepository: NotificationRepository
  ) {}

  public async execute(owner: NotificationOwner, notificationId: string): Promise<Notification> {
    // 404 for missing and for another owner's notification, identically — the
    // delete below can therefore only ever reach a document this caller owns.
    const notification = await this.getNotification.execute(owner, notificationId);

    await this.notificationRepository.deleteById(owner, notificationId);

    return notification;
  }
}
