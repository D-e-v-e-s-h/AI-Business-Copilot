import { randomUUID } from "node:crypto";

import type { ActivityLogger } from "../../activity-logs/domain/ports/activity-logger.js";
import type { Notifier } from "../../notifications/domain/ports/notifier.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type {
  ApplicationType,
  AuthenticationType,
  Integration,
  IntegrationCredentials
} from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";
import { normaliseAllowedOrigins } from "../domain/services/browser-origin.service.js";

export type CreateIntegrationInput = {
  companyId: string;
  /** The acting user, from the verified JWT — recorded on the activity log. */
  userId: string;
  applicationName: string;
  applicationType: ApplicationType;
  baseApiUrl: string;
  swaggerUrl: string;
  /**
   * Optional, and an omitted list is the *closed* state rather than an open
   * one: the architecture defines an empty array as permitting no browser
   * origin, so an owner who registers an application before knowing where the
   * widget will live cannot accidentally create an unrestricted one.
   */
  allowedOrigins?: string[];
  authenticationType: AuthenticationType;
  credentials: IntegrationCredentials | null;
  injectSettings: boolean;
  settingsPath: string | null;
};

export class CreateIntegrationUseCase {
  /**
   * `activityLogger` and `notifier` are optional so the many existing tests that
   * exercise only the business rules can keep constructing this use case with a
   * repository alone; the composition root always supplies both. Neither
   * recording nor notifying ever throws (Milestone 20 decision D5, Milestone 21),
   * so no call below needs a `try`/`catch`.
   */
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly activityLogger?: ActivityLogger,
    private readonly notifier?: Notifier
  ) {}

  public async execute(input: CreateIntegrationInput): Promise<Integration> {
    const existing = await this.integrationRepository.findByApplicationName(input.companyId, input.applicationName);

    if (existing) {
      throw new AppError(
        `An integration named "${input.applicationName}" already exists for this company.`,
        409,
        ERROR_CODES.CONFLICT
      );
    }

    const now = new Date().toISOString();

    const integration: Integration = {
      integrationId: randomUUID(),
      companyId: input.companyId,
      applicationName: input.applicationName,
      applicationType: input.applicationType,
      baseApiUrl: input.baseApiUrl,
      swaggerUrl: input.swaggerUrl,
      allowedOrigins: normaliseAllowedOrigins(input.allowedOrigins ?? []),
      authenticationType: input.authenticationType,
      credentials: input.credentials,
      injectSettings: input.injectSettings,
      settingsPath: input.settingsPath,
      swaggerHash: null,
      status: "PENDING",
      lastSyncedAt: null,
      createdAt: now,
      updatedAt: now
    };

    await this.integrationRepository.create(integration);

    // Excalidraw trigger table: "Integration Created → Create activity log."
    // Recorded only after the write succeeds, so a failed create leaves no
    // misleading audit entry. Metadata is the application's identity only —
    // never `credentials`, `baseApiUrl` or `swaggerUrl` (decision D4).
    await this.activityLogger?.record({
      companyId: integration.companyId,
      userId: input.userId,
      action: "CREATE",
      resource: "INTEGRATION",
      resourceId: integration.integrationId,
      metadata: {
        applicationName: integration.applicationName,
        applicationType: integration.applicationType,
        status: integration.status
      }
    });

    // Excalidraw notification trigger table: "Integration Created → Create a
    // success/failure notification." Milestone 21 decision D1 — the recipient is
    // the acting user from the verified JWT, the same identity the activity log
    // records above. Only the success half is emitted: the notification is
    // created after the write has already succeeded, so a failed create produces
    // no notification rather than a misleading one (the FAILURE type stays
    // declared but unassigned, as Milestone 20 did with FAILURE and Milestone 18
    // with FAILED).
    //
    // The message carries the application's name only — never `credentials`,
    // `baseApiUrl` or `swaggerUrl`, matching the audit metadata rule above.
    await this.notifier?.notify({
      companyId: integration.companyId,
      userId: input.userId,
      message: `Integration "${integration.applicationName}" was created successfully.`
    });

    return integration;
  }
}
