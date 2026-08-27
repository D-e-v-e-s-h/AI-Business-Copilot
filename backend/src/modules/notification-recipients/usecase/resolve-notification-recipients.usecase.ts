import { logger, toErrorMessage } from "../../../config/logger.js";
import type { PermissionLookup } from "../domain/ports/permission-lookup.js";
import type { NotificationRecipientRepository } from "../domain/repository/notification-recipient.repository.js";

/**
 * Architecture_Design.excalidraw "Recipient-Resolution Flow":
 *
 *   SYSTEM / SCHEDULED EVENT → companyId → Notification Recipient Resolver
 *     → notification_recipients → Filter by Required Permission
 *     → Resolve userId[] → Create Notification → notifications
 *     → One Notification per Recipient
 *
 * and its "Notification Recipient Rule": *"System/scheduled events: resolve
 * recipients from notification_recipients → filter by companyId → filter by
 * required permission → create one notification per recipient."*
 *
 * The permission filter is the whole design, and it is deliberately not a new
 * audience vocabulary: a role that cannot see integrations should not be told
 * an integration broke, and a role that cannot see analytics should not be told
 * a report was produced from them. Asking the **existing** Milestone 7 check
 * means the audience of a notification can never drift from the authorization
 * model that governs the thing being announced.
 *
 * The check runs once per *distinct role*, not once per user: a company's users
 * share a handful of roles, and `CachedPermissionRepository` would otherwise be
 * asked the same question once for every employee.
 *
 * **`execute` never rejects.** It is called from trigger sites inside business
 * operations that have already succeeded (approved decision 14), so a
 * Firestore or Redis problem here degrades to "nobody was notified" — logged,
 * never thrown. The empty array is also the ordinary, non-exceptional answer
 * for a company none of whose users has ever opened the Copilot.
 */
export class ResolveNotificationRecipientsUseCase {
  public constructor(
    private readonly recipientRepository: NotificationRecipientRepository,
    private readonly permissionLookup: PermissionLookup
  ) {}

  public async execute(companyId: string, permission: string): Promise<string[]> {
    try {
      const recipients = await this.recipientRepository.listByCompany(companyId);

      if (recipients.length === 0) {
        return [];
      }

      const roles = [...new Set(recipients.map((recipient) => recipient.role))];
      const granted = new Set<string>();

      await Promise.all(
        roles.map(async (role) => {
          if (await this.permissionLookup.execute({ companyId, role, permission })) {
            granted.add(role);
          }
        })
      );

      const userIds = new Set(
        recipients.filter((recipient) => granted.has(recipient.role)).map((recipient) => recipient.userId)
      );

      // Sorted so a fan-out writes its notifications in a stable order and a
      // test can assert on the resolved set rather than on Firestore's document
      // ordering — the same determinism rule as the M19/M20/M21 tie-breakers.
      return [...userIds].sort();
    } catch (error) {
      logger.error("Failed to resolve notification recipients.", {
        companyId,
        permission,
        errorMessage: toErrorMessage(error)
      });

      return [];
    }
  }
}
