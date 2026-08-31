import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreNotificationRecipientRepository } from "../../infrastructure/firestore/repository/notification-recipient.repository.js";
import { cacheRedis } from "../../infrastructure/redis/client.js";
import { RedisRecipientObservationThrottle } from "../../infrastructure/redis/recipient-observation.repository.js";
import { getCheckPermissionUseCase } from "../ai-permissions/index.js";
import type { NotificationRecipientObserver } from "./domain/ports/notification-recipient-observer.js";
import type { NotificationRecipientRepository } from "./domain/repository/notification-recipient.repository.js";
import { RecordNotificationRecipientUseCase } from "./usecase/record-notification-recipient.usecase.js";
import { ResolveNotificationRecipientsUseCase } from "./usecase/resolve-notification-recipients.usecase.js";

let recipientRepository: NotificationRecipientRepository | undefined;
let observer: NotificationRecipientObserver | undefined;
let resolver: ResolveNotificationRecipientsUseCase | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so the middleware and the trigger sites can defer importing this file
 * until a request or a job actually needs it — keeping Firestore/Redis wiring
 * out of code paths that inject fakes, matching modules/notifications/index.ts.
 *
 * There is no controller, route, DTO or permission anywhere in this module: the
 * Excalidraw's USER_DIRECTORY block defines a collection and a resolution flow,
 * and no API table. It is reached only from the observation middleware and from
 * the system-notification fan-out, the same internal-only shape as the Tool
 * Registry (M10), Tool Execution (M14) and report generation (M15).
 */
const getNotificationRecipientRepository = (): NotificationRecipientRepository => {
  recipientRepository ??= new FirestoreNotificationRecipientRepository(firestore);

  return recipientRepository;
};

/**
 * Shared as a single instance: it is stateless, every authenticated request
 * wants the same failure-isolated observer, and its throttle must be one
 * Redis-backed window rather than a fresh one per request.
 */
export const getNotificationRecipientObserver = (): NotificationRecipientObserver => {
  observer ??= new RecordNotificationRecipientUseCase(
    getNotificationRecipientRepository(),
    new RedisRecipientObservationThrottle(cacheRedis)
  );

  return observer;
};

/**
 * The resolver asks Milestone 7's own `CheckPermissionUseCase` — through the
 * structural `PermissionLookup` port — so recipient resolution and request
 * authorization can never disagree about what a role may see, and both read
 * through the same `CachedPermissionRepository`.
 */
export const getResolveNotificationRecipientsUseCase = (): ResolveNotificationRecipientsUseCase => {
  resolver ??= new ResolveNotificationRecipientsUseCase(
    getNotificationRecipientRepository(),
    getCheckPermissionUseCase()
  );

  return resolver;
};
