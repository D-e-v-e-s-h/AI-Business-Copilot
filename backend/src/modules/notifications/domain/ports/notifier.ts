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
 * rule: a notification nobody can read is not a notification, and the
 * architecture defines no users collection from which a company's recipients
 * could be resolved. The trigger table's three user-less rows ("Report
 * Generated", "Integration Failed", "Report Delivery Failed") stay deferred
 * until such a mechanism exists.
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
