import type { NotificationOwner, NotificationRepository } from "../domain/repository/notification.repository.js";

export type DeleteAllNotificationsResult = {
  deletedCount: number;
};

/**
 * `DELETE /api/notifications` — "Delete (clear) all notifications of the
 * logged-in user."
 *
 * Hard delete (decision D6), bounded to the authenticated owner by the
 * repository: "all" can only ever mean this user's own notifications, never the
 * company's. A user with nothing to clear gets a successful `deletedCount: 0`.
 */
export class DeleteAllNotificationsUseCase {
  public constructor(private readonly notificationRepository: NotificationRepository) {}

  public async execute(owner: NotificationOwner): Promise<DeleteAllNotificationsResult> {
    const deletedCount = await this.notificationRepository.deleteAll(owner);

    return { deletedCount };
  }
}
