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
import { normaliseAllowedOrigins } from "../domain/services/browser-origin.service.js";

export type UpdateIntegrationInput = {
  companyId: string;
  /** The acting user, from the verified JWT — recorded on the activity log. */
  userId: string;
  integrationId: string;
  applicationName?: string;
  applicationType?: ApplicationType;
  baseApiUrl?: string;
  swaggerUrl?: string;
  allowedOrigins?: string[];
  authenticationType?: AuthenticationType;
  credentials?: IntegrationCredentials | null;
  injectSettings?: boolean;
  settingsPath?: string | null;
};

/**
 * The names of the fields this request actually set — never their values.
 *
 * This is what makes a credential rotation auditable without the audit trail
 * becoming a place credentials are stored: the log records that `credentials`
 * changed, and nothing about what they changed to. The identity keys are
 * excluded because they address the request rather than being edited by it.
 */
const changedFieldNames = (input: UpdateIntegrationInput): string[] =>
  Object.entries(input)
    .filter(([key, value]) => value !== undefined && key !== "companyId" && key !== "userId" && key !== "integrationId")
    .map(([key]) => key)
    .sort();

export class UpdateIntegrationUseCase {
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly activityLogger?: ActivityLogger
  ) {}

  public async execute(input: UpdateIntegrationInput): Promise<Integration> {
    const existing = await this.integrationRepository.findById(input.companyId, input.integrationId);

    if (!existing) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    if (input.applicationName && input.applicationName !== existing.applicationName) {
      const duplicate = await this.integrationRepository.findByApplicationName(input.companyId, input.applicationName);

      if (duplicate && duplicate.integrationId !== existing.integrationId) {
        throw new AppError(
          `An integration named "${input.applicationName}" already exists for this company.`,
          409,
          ERROR_CODES.CONFLICT
        );
      }
    }

    const merged: Integration = {
      ...existing,
      applicationName: input.applicationName ?? existing.applicationName,
      applicationType: input.applicationType ?? existing.applicationType,
      baseApiUrl: input.baseApiUrl ?? existing.baseApiUrl,
      swaggerUrl: input.swaggerUrl ?? existing.swaggerUrl,
      // Full replacement, not a merge: an owner revoking an origin sends the
      // list without it, and there is no other way to remove one.
      allowedOrigins:
        input.allowedOrigins !== undefined ? normaliseAllowedOrigins(input.allowedOrigins) : existing.allowedOrigins,
      authenticationType: input.authenticationType ?? existing.authenticationType,
      credentials: input.authenticationType !== undefined ? (input.credentials ?? null) : existing.credentials,
      injectSettings: input.injectSettings ?? existing.injectSettings,
      settingsPath: input.settingsPath !== undefined ? input.settingsPath : existing.settingsPath,
      updatedAt: new Date().toISOString()
    };

    if (merged.injectSettings && !merged.settingsPath) {
      throw new AppError(
        "settingsPath is required when injectSettings is true.",
        400,
        ERROR_CODES.VALIDATION_ERROR,
        { settingsPath: "Required when injectSettings is true" }
      );
    }

    await this.integrationRepository.update(merged);

    // Excalidraw trigger table: "Integration Updated → Create activity log."
    await this.activityLogger?.record({
      companyId: merged.companyId,
      userId: input.userId,
      action: "UPDATE",
      resource: "INTEGRATION",
      resourceId: merged.integrationId,
      metadata: {
        applicationName: merged.applicationName,
        updatedFields: changedFieldNames(input)
      }
    });

    return merged;
  }
}
