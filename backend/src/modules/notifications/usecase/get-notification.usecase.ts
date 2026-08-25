import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { Notification } from "../domain/entities/notification.entity.js";
import type { NotificationOwner, NotificationRepository } from "../domain/repository/notification.repository.js";

/**
 * `GET /api/notifications/:notificationId`. A notification that does not exist,
 * one belonging to another user and one belonging to another company all
 * produce an identical 404, so a caller cannot probe them apart — the shape
 * Milestone 8 established and Milestone 19 reused for conversations.
 */
export class GetNotificationUseCase {
  public constructor(private readonly notificationRepository: NotificationRepository) {}

  public async execute(owner: NotificationOwner, notificationId: string): Promise<Notification> {
    const notification = await this.notificationRepository.findById(owner, notificationId);

    if (!notification) {
      throw new AppError("Notification not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return notification;
  }
}
