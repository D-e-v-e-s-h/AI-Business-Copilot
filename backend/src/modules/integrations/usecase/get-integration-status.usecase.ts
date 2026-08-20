import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { IntegrationStatus } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

export type IntegrationStatusResult = {
  integrationId: string;
  status: IntegrationStatus;
  lastSyncedAt: string | null;
};

export class GetIntegrationStatusUseCase {
  public constructor(private readonly integrationRepository: IntegrationRepository) {}

  public async execute(companyId: string, integrationId: string): Promise<IntegrationStatusResult> {
    const integration = await this.integrationRepository.findById(companyId, integrationId);

    if (!integration) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return {
      integrationId: integration.integrationId,
      status: integration.status,
      lastSyncedAt: integration.lastSyncedAt
    };
  }
}
