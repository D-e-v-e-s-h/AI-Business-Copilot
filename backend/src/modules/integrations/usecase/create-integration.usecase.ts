import { randomUUID } from "node:crypto";

import type { ActivityLogger } from "../../activity-logs/domain/ports/activity-logger.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type {
  ApplicationType,
  AuthenticationType,
  Integration,
  IntegrationCredentials
} from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

export type CreateIntegrationInput = {
  companyId: string;
  /** The acting user, from the verified JWT — recorded on the activity log. */
  userId: string;
  applicationName: string;
  applicationType: ApplicationType;
  baseApiUrl: string;
  swaggerUrl: string;
  authenticationType: AuthenticationType;
  credentials: IntegrationCredentials | null;
  injectSettings: boolean;
  settingsPath: string | null;
};

export class CreateIntegrationUseCase {
  /**
   * `activityLogger` is optional so the many existing tests that exercise only
   * the business rules can keep constructing this use case with a repository
   * alone; the composition root always supplies it. Recording never throws
   * (Milestone 20 decision D5), so no call below needs a `try`/`catch`.
   */
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly activityLogger?: ActivityLogger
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

    return integration;
  }
}
