import type { NotificationType } from "../entities/notification.entity.js";

/**
 * What a system/scheduled operation hands to the notification trail.
 *
 * The difference from `NotificationRecord` is the one thing Milestone 25 adds:
 * a user-initiated trigger *knows* its recipient (the acting JWT user, decision
 * D1, unchanged), whereas a scheduled one knows only a `companyId` and which
 * permission its audience must hold. `permission` therefore replaces `userId` —
 * it is not an extra field on the same shape, and there is deliberately no way
 * to spell "everyone" or "the system".
 *
 * The same content rule applies as to `NotificationRecord`: never put
 * credentials, tokens, raw API responses or message content in `message`.
 */
export type SystemNotificationRecord = {
  companyId: string;
  /**
   * The permission a role must hold to receive this notification, from
   * `domain/constants/system-notification-audience.ts`. Never a string composed
   * at the call site.
   */
  permission: string;
  type?: NotificationType;
  message: string;
  /**
   * Milestone 40. Forwarded verbatim to every resolved recipient's own
   * notification, so a fanned-out system notification points its whole audience
   * at the same place. Absent means `null`, as on `NotificationRecord`.
   */
  redirectPath?: string | null;
};

/**
 * The internal write port scheduled operations depend on, alongside — never
 * instead of — Milestone 21's `Notifier`, which is untouched and still serves
 * every user-initiated trigger.
 *
 * **`notifySystem` never rejects**, for the same reason and in the same place
 * as `Notifier.notify`: a report that has already been generated must not be
 * failed because its notifications could not be resolved or written.
 */
export interface SystemNotifier {
  notifySystem(entry: SystemNotificationRecord): Promise<void>;
}
