import { logger, toErrorMessage } from "../../../config/logger.js";
import {
  computeRecipientId,
  type NotificationRecipient
} from "../domain/entities/notification-recipient.entity.js";
import type {
  NotificationRecipientObserver,
  ObservedIdentity
} from "../domain/ports/notification-recipient-observer.js";
import type { RecipientObservationThrottle } from "../domain/ports/recipient-observation-throttle.js";
import type { NotificationRecipientRepository } from "../domain/repository/notification-recipient.repository.js";

/**
 * The single implementation of the internal `NotificationRecipientObserver`
 * port, and the one place approved decision 5 lives: **recording a recipient is
 * best-effort and can never fail or delay the request that triggered it.**
 *
 * Centralising the guarantee here rather than at the middleware is the same
 * reasoning as `RecordActivityUseCase` (M20) and `CreateNotificationUseCase`
 * (M21): because `observe` resolves unconditionally, no caller can accidentally
 * make directory maintenance load-bearing, even by awaiting it.
 *
 * The write is a read-then-upsert rather than a blind overwrite so `createdAt`
 * records when the user was *first* observed and survives every refresh, and it
 * is keyed by the deterministic `recipientId` so two instances observing the
 * same user concurrently converge on one document instead of two.
 *
 * A failure is surfaced through the existing `console` mechanism as identifiers
 * only — never a token, never an email — matching the log-safety rule the
 * Milestone 17 audit checked across every logging site.
 */
export class RecordNotificationRecipientUseCase implements NotificationRecipientObserver {
  public constructor(
    private readonly recipientRepository: NotificationRecipientRepository,
    private readonly throttle: RecipientObservationThrottle
  ) {}

  public async observe(identity: ObservedIdentity): Promise<void> {
    try {
      if (!(await this.throttle.shouldRecord(identity.companyId, identity.userId, identity.role))) {
        return;
      }

      const now = new Date().toISOString();
      const existing = await this.recipientRepository.findByUser(identity.companyId, identity.userId);

      const recipient: NotificationRecipient = {
        // Recomputed rather than reused from `existing`: the id is a pure
        // function of the two identifiers, so a stored document carrying a
        // different one (written before this rule existed, or by hand) is
        // corrected on its next refresh instead of being perpetuated.
        recipientId: computeRecipientId(identity.companyId, identity.userId),
        companyId: identity.companyId,
        userId: identity.userId,
        // The token's role always wins: a user promoted or demoted in the main
        // application must resolve against their new permissions immediately,
        // and the JWT is the source of truth for identity.
        role: identity.role,
        lastSeenAt: now,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now
      };

      await this.recipientRepository.save(recipient);
    } catch (error) {
      logger.error("Failed to record notification recipient.", {
        companyId: identity.companyId,
        userId: identity.userId,
        errorMessage: toErrorMessage(error)
      });
    }
  }
}
