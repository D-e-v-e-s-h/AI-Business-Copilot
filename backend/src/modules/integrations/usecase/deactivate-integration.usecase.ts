import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { Integration } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

export class DeactivateIntegrationUseCase {
  public constructor(private readonly integrationRepository: IntegrationRepository) {}

  public async execute(companyId: string, integrationId: string): Promise<Integration> {
    const existing = await this.integrationRepository.findById(companyId, integrationId);

    if (!existing) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    const updated: Integration = { ...existing, status: "INACTIVE", updatedAt: new Date().toISOString() };

    await this.integrationRepository.update(updated);

    return updated;
  }
}
