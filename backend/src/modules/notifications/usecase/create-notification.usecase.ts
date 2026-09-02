import { randomUUID } from "node:crypto";

import { logger, toErrorMessage } from "../../../config/logger.js";

import type { Notification } from "../domain/entities/notification.entity.js";
import type { Notifier, NotificationRecord } from "../domain/ports/notifier.js";
import type { NotificationRepository } from "../domain/repository/notification.repository.js";
import { buildNotificationMessage } from "../domain/services/notification-message.service.js";

/**
 * The single implementation of the internal `Notifier` port, and the one place
 * Milestone 21's failure-isolation guarantee lives: **notification creation is
 * best-effort and can never fail the originating business operation.**
 *
 * Centralising the guarantee here rather than at each call site is the point,
 * exactly as Milestone 20 did for `RecordActivityUseCase`. Two trigger sites
 * each wrapping their own `try`/`catch` would be two chances to get it wrong,
 * and a third trigger added later would start out unguarded. Because `notify`
 * resolves unconditionally, a caller cannot accidentally make a notification
 * write load-bearing even by awaiting it.
 *
 * A failure is still surfaced — notifications that silently stop being created
 * are worse than ones that visibly fail — but only through the existing
 * `console` mechanism, and only as identifiers plus `error.message`, never the
 * message text, matching the log-safety rule the Milestone 17 audit checked
 * across every logging site.
 */
export class CreateNotificationUseCase implements Notifier {
  public constructor(private readonly notificationRepository: NotificationRepository) {}

  public async notify(entry: NotificationRecord): Promise<void> {
    try {
      const now = new Date().toISOString();

      const notification: Notification = {
        notificationId: randomUUID(),
        companyId: entry.companyId,
        userId: entry.userId,
        type: entry.type ?? "SUCCESS",
        message: buildNotificationMessage(entry.message),
        isRead: false,
        // Milestone 40. The trigger decides, and only one of the five has a
        // destination the architecture defines. `?? null` rather than a default
        // parameter so an explicit `null` and an omitted field are the same
        // thing, and the stored document keeps the shape the frozen collection
        // and every read DTO already expect.
        redirectPath: entry.redirectPath ?? null,
        createdAt: now,
        updatedAt: now
      };

      await this.notificationRepository.save(notification);
    } catch (error) {
      logger.error("Failed to create notification.", {
        companyId: entry.companyId,
        userId: entry.userId,
        type: entry.type ?? "SUCCESS",
        errorMessage: toErrorMessage(error)
      });
    }
  }
}
