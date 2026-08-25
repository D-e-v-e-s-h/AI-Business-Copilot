/**
 * Architecture_Design.excalidraw "Collection 6: notifications" — "Stores
 * notifications visible to users". The field set below is the Excalidraw's
 * exactly (`notificationId, companyId, userId, type, message, isRead,
 * redirectPath, createdAt, updatedAt`), which is authoritative over
 * PROJECT_CONTEXT.md Chapter 4's older list (`notificationData, read, onClick`),
 * per the standing Excalidraw-priority rule established in Milestone 8 and
 * re-applied in Milestones 19 and 20.
 */

/**
 * Milestone 21 decision D4: the type vocabulary is `SUCCESS | FAILURE` and
 * nothing wider.
 *
 * Both values are derived rather than invented — the Excalidraw's own example
 * document carries `"type": "SUCCESS"`, and its trigger table asks for a
 * "success/failure notification". A wider UI-oriented set (INFO, WARNING) would
 * be a vocabulary the architecture never defines, and once documents are
 * persisted a vocabulary cannot be narrowed again.
 *
 * Milestone 21 emits only `SUCCESS`: both approved triggers notify after their
 * business operation has already succeeded. `FAILURE` is declared because the
 * trigger table's failure rows ("Integration Failed", "Report Delivery Failed")
 * are deferred rather than cancelled, and a later milestone recording them must
 * not have to widen the stored vocabulary. Milestone 20 handled
 * `ACTIVITY_STATUSES` and Milestone 18 handled `Integration.status = "FAILED"`
 * the same way: declared first, assigned later.
 */
export const NOTIFICATION_TYPES = ["SUCCESS", "FAILURE"] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const isNotificationType = (value: string): value is NotificationType =>
  (NOTIFICATION_TYPES as readonly string[]).includes(value);

/**
 * A notification is owned by exactly one user of one company. Unlike an activity
 * log — which is company-wide and readable by Super Admin/Admin — every
 * notification read and write is scoped by `companyId` **and** `userId`, the
 * same ownership model Milestone 19 established for conversations. The frozen
 * API table states it directly: "for the logged-in user" / "of the logged-in
 * user".
 */
export interface Notification {
  notificationId: string;
  companyId: string;
  userId: string;
  type: NotificationType;
  /** Human-readable, rendered at write time; bounded by `buildNotificationMessage`. */
  message: string;
  isRead: boolean;
  /**
   * A frontend route to open when the notification is clicked.
   *
   * Milestone 21 decision D5: always `null`. The Excalidraw shows one example
   * value (`"/reports"`) but defines no frontend route map anywhere, and the
   * backend cannot verify a path it invented. The field is kept because it is
   * part of the frozen collection; a later milestone can populate it once real
   * routes exist, with no schema change.
   */
  redirectPath: string | null;
  createdAt: string;
  updatedAt: string;
}
