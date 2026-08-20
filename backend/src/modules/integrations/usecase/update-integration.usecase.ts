import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type {
  ApplicationType,
  AuthenticationType,
  Integration,
  IntegrationCredentials
} from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

export type UpdateIntegrationInput = {
  companyId: string;
  integrationId: string;
  applicationName?: string;
  applicationType?: ApplicationType;
  baseApiUrl?: string;
  swaggerUrl?: string;
  authenticationType?: AuthenticationType;
  credentials?: IntegrationCredentials | null;
  injectSettings?: boolean;
  settingsPath?: string | null;
};

export class UpdateIntegrationUseCase {
  public constructor(private readonly integrationRepository: IntegrationRepository) {}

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

    return merged;
  }
}
