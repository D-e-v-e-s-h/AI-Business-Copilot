import type { ActivityLogger } from "../../activity-logs/domain/ports/activity-logger.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { Integration } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

export class DeactivateIntegrationUseCase {
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly activityLogger?: ActivityLogger
  ) {}

  public async execute(companyId: string, integrationId: string, userId: string): Promise<Integration> {
    const existing = await this.integrationRepository.findById(companyId, integrationId);

    if (!existing) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    const updated: Integration = { ...existing, status: "INACTIVE", updatedAt: new Date().toISOString() };

    await this.integrationRepository.update(updated);

    // Excalidraw trigger table: "Integration Activated/Deactivated → Create
    // activity log." Deactivation is the change that stops tool execution
    // (Milestone 14), so recording who did it and what it replaced matters.
    await this.activityLogger?.record({
      companyId: updated.companyId,
      userId,
      action: "DEACTIVATE",
      resource: "INTEGRATION",
      resourceId: updated.integrationId,
      metadata: {
        applicationName: updated.applicationName,
        previousStatus: existing.status,
        status: updated.status
      }
    });

    return updated;
  }
}
