import type { NotificationType } from "../entities/notification.entity.js";

/**
 * What a business operation hands to the notification trail. Deliberately
 * narrower than the stored entity: `notificationId`, `isRead`, `createdAt` and
 * `updatedAt` belong to the writer, and `type` defaults to SUCCESS because both
 * Milestone 21 triggers notify only after their operation has already succeeded.
 *
 * `companyId` and `userId` are the recipient, and both must be a real
 * authenticated identity carried in from the verified JWT (decision D1). There
 * is deliberately no SYSTEM recipient, no broadcast value and no last-acting-user
 * rule: a notification nobody can read is not a notification.
 *
 * That restriction is why this port serves only the trigger table's
 * *user-initiated* rows ("Integration Created", "Tools Generated"). The three
 * user-less rows — "Report Generated", "Integration Failed" and "Report
 * Delivery Failed" — have no acting JWT, and Milestone 21 left them deferred
 * because the architecture then defined nowhere to look a company's recipients
 * up. Milestone 25's `notification_recipients` directory supplied that, and all
 * three now fire through `SystemNotifier`, which takes a `companyId` and a
 * required permission instead of a `userId` and fans out one ordinary
 * notification per resolved recipient — each written through this port. This
 * shape is unchanged by that: it is still the user-initiated half.
 *
 * Never put credentials, tokens, raw API responses or message content in
 * `message`; it is stored verbatim (bounded by `buildNotificationMessage`) and
 * returned by the read APIs.
 */
export type NotificationRecord = {
  companyId: string;
  /** The recipient — always a real authenticated user (decision D1). */
  userId: string;
  type?: NotificationType;
  message: string;
  /**
   * Where clicking this notification should take the reader — Milestone 40.
   *
   * Optional, and **absent means `null`**, which is what every trigger but one
   * passes. The Excalidraw's `notifications` collection has always carried the
   * field and its sample document shows exactly one concrete value,
   * `"redirectPath": "/reports"`; no route map for anything else exists, so
   * nothing else is invented here. A trigger opts in by passing a path, rather
   * than this port guessing one from the message or the type.
   *
   * It is a frontend route, never a backend one: the reader is a person in a
   * browser, not a caller of this API.
   */
  redirectPath?: string | null;
};

/**
 * The internal write port other modules depend on (Milestone 21), mirroring
 * Milestone 20's `ActivityLogger`. There is no REST write endpoint: the
 * Excalidraw's NOTIFICATION APIs table defines six read/update/delete rows and
 * its trigger table — labelled "Internal (Not Exposed)" — shows notifications
 * being created by business operations rather than by a client. The same shape
 * as the Tool Registry (M10), Tool Execution (M14) and report generation (M15).
 *
 * **`notify` never rejects.** Failure isolation lives in the implementation,
 * once, so no trigger site needs a `try`/`catch` and no future one can forget: a
 * business operation that has already succeeded must never be failed or rolled
 * back because Firestore could not store its notification.
 */
export interface Notifier {
  notify(entry: NotificationRecord): Promise<void>;
}
