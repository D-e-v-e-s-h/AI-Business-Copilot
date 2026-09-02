import { logger, toErrorMessage } from "../../../config/logger.js";
import type { NotificationRecipientResolver } from "../domain/ports/notification-recipient-resolver.js";
import type { Notifier } from "../domain/ports/notifier.js";
import type { SystemNotificationRecord, SystemNotifier } from "../domain/ports/system-notifier.js";

/**
 * How many notifications one system event may fan out to. A company's Copilot
 * user base is a handful to a few dozen people, so this bound is never reached
 * in practice — it exists so that a directory that has somehow grown unbounded
 * cannot turn one cron tick into an unbounded burst of Firestore writes. The
 * same "bounded by construction" reasoning as Milestone 21's 50-document bulk
 * chunks and Milestone 15's exactly-four concurrent section calls.
 */
export const MAX_SYSTEM_NOTIFICATION_RECIPIENTS = 200;

/**
 * The single implementation of the internal `SystemNotifier` port — the tail of
 * Architecture_Design.excalidraw's "Recipient-Resolution Flow":
 *
 *   … → Resolve userId[] → Create Notification → notifications
 *     → One Notification per Recipient
 *
 * The last line of that flow is the design decision worth stating plainly:
 * **fan-out produces ordinary, user-owned notification documents.** Each
 * resolved recipient gets a document indistinguishable from one a Milestone 21
 * trigger wrote, so `isRead`, delete, `unreadCount` and the `companyId + userId`
 * ownership rule keep working exactly as they shipped, and all six frozen read
 * APIs are untouched. The Excalidraw says so directly: "Notification delivery is
 * user-specific; there are no company-wide/broadcast notification documents."
 *
 * This use case therefore adds no persistence of its own. It resolves, then
 * delegates every write to Milestone 21's `Notifier` — which is also where the
 * never-rejects guarantee for the writes already lives, so a single recipient's
 * failed write cannot stop the others or the caller.
 *
 * `notifySystem` never rejects (approved decision 14). It is called from
 * business operations that have already succeeded, and resolution touches
 * Firestore and Redis, so the failure isolation has to cover the resolve step
 * too — not only the writes.
 */
export class NotifySystemRecipientsUseCase implements SystemNotifier {
  public constructor(
    private readonly recipientResolver: NotificationRecipientResolver,
    private readonly notifier: Notifier
  ) {}

  public async notifySystem(entry: SystemNotificationRecord): Promise<void> {
    try {
      const recipients = await this.recipientResolver.execute(entry.companyId, entry.permission);

      if (recipients.length === 0) {
        // Not an error: a company whose users have never opened the Copilot has
        // nobody to tell. Logged rather than silent, because a system event
        // reaching nobody is worth being able to see in an operator's logs —
        // identifiers only, never the message.
        logger.warn("No notification recipients resolved; notification not created.", {
          companyId: entry.companyId,
          permission: entry.permission
        });

        return;
      }

      // Sequential rather than concurrent: this runs on a background worker
      // with nothing waiting on it, and a company-sized burst of simultaneous
      // Firestore writes is a cost with no benefit here.
      for (const userId of recipients.slice(0, MAX_SYSTEM_NOTIFICATION_RECIPIENTS)) {
        // Per-recipient isolation on top of the port's own never-rejects
        // contract. A fan-out is N independent notifications, and the Nth
        // recipient has done nothing to deserve losing theirs because the
        // first one's write failed — so a contract violation degrades to one
        // missing notification rather than all of them.
        try {
          await this.notifier.notify({
            companyId: entry.companyId,
            userId,
            type: entry.type,
            message: entry.message,
            redirectPath: entry.redirectPath
          });
        } catch (error) {
          logger.error("Failed to notify one system recipient.", {
            companyId: entry.companyId,
            userId,
            errorMessage: toErrorMessage(error)
          });
        }
      }
    } catch (error) {
      logger.error("Failed to notify system recipients.", {
        companyId: entry.companyId,
        permission: entry.permission,
        errorMessage: toErrorMessage(error)
      });
    }
  }
}
