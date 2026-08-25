import type { Notification } from "../domain/entities/notification.entity.js";
import type { NotificationOwner, NotificationRepository } from "../domain/repository/notification.repository.js";

export type ListNotificationsInput = {
  /** Always from the verified JWT — never from the request. */
  owner: NotificationOwner;
  isRead?: boolean;
  page: number;
  limit: number;
};

export type ListNotificationsResult = {
  items: Notification[];
  total: number;
  unreadCount: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * `GET /api/notifications` — the Excalidraw's "Get all notifications for the
 * logged-in user".
 *
 * Ownership is applied by the repository on every read, so this listing can
 * never widen beyond the caller: there is no `userId` filter to supply and none
 * would be honoured, which is the difference from Milestone 20's activity-log
 * listing (a company-wide administrative read that *does* take one).
 */
export class ListNotificationsUseCase {
  public constructor(private readonly notificationRepository: NotificationRepository) {}

  public async execute(input: ListNotificationsInput): Promise<ListNotificationsResult> {
    const { items, total, unreadCount } = await this.notificationRepository.listByOwner(input.owner, {
      isRead: input.isRead,
      page: input.page,
      limit: input.limit
    });

    return {
      items,
      total,
      unreadCount,
      page: input.page,
      limit: input.limit,
      totalPages: Math.ceil(total / input.limit)
    };
  }
}
