import { randomUUID } from "node:crypto";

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
  public constructor(private readonly integrationRepository: IntegrationRepository) {}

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

    return integration;
  }
}
