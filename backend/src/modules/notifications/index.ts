import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreNotificationRepository } from "../../infrastructure/firestore/repository/notification.repository.js";
import { getResolveNotificationRecipientsUseCase } from "../notification-recipients/index.js";
import type { Notifier } from "./domain/ports/notifier.js";
import type { SystemNotifier } from "./domain/ports/system-notifier.js";
import type { NotificationRepository } from "./domain/repository/notification.repository.js";
import { CreateNotificationUseCase } from "./usecase/create-notification.usecase.js";
import { NotifySystemRecipientsUseCase } from "./usecase/notify-system-recipients.usecase.js";
import { DeleteAllNotificationsUseCase } from "./usecase/delete-all-notifications.usecase.js";
import { DeleteNotificationUseCase } from "./usecase/delete-notification.usecase.js";
import { GetNotificationUseCase } from "./usecase/get-notification.usecase.js";
import { ListNotificationsUseCase } from "./usecase/list-notifications.usecase.js";
import { MarkAllNotificationsReadUseCase } from "./usecase/mark-all-notifications-read.usecase.js";
import { MarkNotificationReadUseCase } from "./usecase/mark-notification-read.usecase.js";

let notificationRepository: NotificationRepository | undefined;
let notifier: Notifier | undefined;
let systemNotifier: SystemNotifier | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so controllers and trigger sites can defer importing this file until a
 * request actually needs it — keeping Firestore wiring out of code paths that
 * inject fakes, matching modules/activity-logs/index.ts.
 */
const getNotificationRepository = (): NotificationRepository => {
  notificationRepository ??= new FirestoreNotificationRepository(firestore);

  return notificationRepository;
};

export const getListNotificationsUseCase = (): ListNotificationsUseCase =>
  new ListNotificationsUseCase(getNotificationRepository());

export const getGetNotificationUseCase = (): GetNotificationUseCase =>
  new GetNotificationUseCase(getNotificationRepository());

export const getMarkNotificationReadUseCase = (): MarkNotificationReadUseCase =>
  new MarkNotificationReadUseCase(getGetNotificationUseCase(), getNotificationRepository());

export const getMarkAllNotificationsReadUseCase = (): MarkAllNotificationsReadUseCase =>
  new MarkAllNotificationsReadUseCase(getNotificationRepository());

export const getDeleteNotificationUseCase = (): DeleteNotificationUseCase =>
  new DeleteNotificationUseCase(getGetNotificationUseCase(), getNotificationRepository());

export const getDeleteAllNotificationsUseCase = (): DeleteAllNotificationsUseCase =>
  new DeleteAllNotificationsUseCase(getNotificationRepository());

/**
 * The internal write side (no REST route, no permission — the architecture
 * defines neither). Shared as a single instance because it is stateless and
 * every trigger site wants the same failure-isolated notifier; the modules that
 * emit notifications wire it in through the `Notifier` port, never by importing
 * the Firestore repository. Mirrors `getActivityLogger()` exactly.
 */
export const getNotifier = (): Notifier => {
  notifier ??= new CreateNotificationUseCase(getNotificationRepository());

  return notifier;
};

/**
 * Milestone 25 — the same internal write side for operations that have no
 * acting user. It resolves recipients from the `notification_recipients`
 * directory and then writes through `getNotifier()` above, so a scheduled
 * notification and a user-initiated one are the same document written by the
 * same code; only the way the recipient was found differs.
 */
export const getSystemNotifier = (): SystemNotifier => {
  systemNotifier ??= new NotifySystemRecipientsUseCase(getResolveNotificationRecipientsUseCase(), getNotifier());

  return systemNotifier;
};
