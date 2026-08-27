import type { RequestHandler } from "express";

import { logger, toErrorMessage } from "../../config/logger.js";
import type { NotificationRecipientObserver } from "../../modules/notification-recipients/domain/ports/notification-recipient-observer.js";

export type ObserveNotificationRecipientOptions = {
  observer?: NotificationRecipientObserver;
};

/**
 * Records the caller in the `notification_recipients` directory —
 * Architecture_Design.excalidraw, "Users are recorded when they make an
 * authenticated request."
 *
 * Registered with `.use()` immediately after `authenticateJwt()` on every
 * authenticated router, so it sees exactly the identities the token verified
 * and nothing else. It is deliberately **not** part of `authenticateJwt`: that
 * middleware decides 401 versus continue, and a directory write has no business
 * anywhere near that decision.
 *
 * Two properties make this safe on the hot path of every API call, and both are
 * approved decision 5:
 *
 *  - **It does not delay the request.** `next()` is called first and the
 *    observation is not awaited, so the response is never behind a Redis or
 *    Firestore round trip. The throttle means the round trip usually is not
 *    made at all.
 *  - **It cannot fail the request.** `observe` never rejects by contract; the
 *    `catch` here is a second belt for a synchronous throw or a future
 *    implementation that breaks the contract, because an unhandled rejection in
 *    a detached promise would take the process down rather than one request.
 *
 * The observer is resolved through a runtime import rather than a static one —
 * the `requirePermission` pattern — so building a router never constructs the
 * Firestore or Redis clients, and tests inject their own.
 */
export const observeNotificationRecipient = (options: ObserveNotificationRecipientOptions = {}): RequestHandler =>
  (request, _response, next) => {
    const user = request.user;

    // Reached only when this middleware is mounted without authentication ahead
    // of it. Nothing to observe, and certainly nothing to invent.
    if (!user) {
      next();
      return;
    }

    next();

    // Deferred to a later turn of the event loop rather than merely un-awaited.
    // An un-awaited async call still runs everything up to its first `await` on
    // the request's own stack, which would put the composition root — and, on a
    // cache miss, the start of a Firestore round trip — in front of the
    // response. `setImmediate` puts *nothing* there.
    setImmediate(() => {
      void (async () => {
        try {
          const observer =
            options.observer ??
            (await import("../../modules/notification-recipients/index.js")).getNotificationRecipientObserver();

          await observer.observe({ companyId: user.companyId, userId: user.userId, role: user.role });
        } catch (error) {
          logger.error("Failed to observe notification recipient.", {
            companyId: user.companyId,
            userId: user.userId,
            errorMessage: toErrorMessage(error)
          });
        }
      })();
    });
  };
