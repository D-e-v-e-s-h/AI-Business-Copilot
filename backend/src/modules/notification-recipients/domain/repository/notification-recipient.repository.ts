import type { NotificationRecipient } from "../entities/notification-recipient.entity.js";

/**
 * Every read and write is scoped by `companyId` — a recipient belongs to
 * exactly one company, and the scoping is applied in the repository rather than
 * only in the use cases so no path can reach another tenant's directory (the
 * Milestone 19/21/22 ownership precedent).
 *
 * There is deliberately **no** cross-company method here. The two schedulers
 * already have their own single, documented cross-tenant reads
 * (`listEnabledAcrossCompanies`, `listSyncableAcrossCompanies`) and hand each
 * unit of work back with its own `companyId`; by the time recipients are
 * resolved, that `companyId` is in hand and the query is tenant-scoped like any
 * request-serving one. Adding a cross-company recipient read would widen the
 * blast radius of a resolution bug from one tenant to all of them for no gain.
 */
export interface NotificationRecipientRepository {
  /**
   * Upsert — used for both the first observation of a user and every refresh.
   * Keyed by the deterministic `recipientId`, so a concurrent double
   * observation overwrites rather than duplicating.
   */
  save(recipient: NotificationRecipient): Promise<void>;

  /** Null when this company has never observed that user. */
  findByUser(companyId: string, userId: string): Promise<NotificationRecipient | null>;

  /**
   * Every observed user of one company, for recipient resolution. Unpaginated
   * by design: this is a company's set of Copilot users, and the caller needs
   * all of them to fan a notification out — a page would silently notify some
   * of them.
   */
  listByCompany(companyId: string): Promise<NotificationRecipient[]>;
}
