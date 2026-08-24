import type { Integration } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

/**
 * "Get All Syncable Integrations (ACTIVE + FAILED)" — the first step of the
 * Milestone 18 Swagger change-detection flow.
 *
 * Internal-only, exactly like Milestone 16's `ListActiveReportSettingsUseCase`:
 * no controller, no route and no permission by design. The scheduler is a
 * trusted internal process running without a user, so there is no companyId to
 * scope by and nothing for the RBAC layer to check; exposing this over HTTP
 * would leak one tenant's integrations to another and is never done.
 */
export class ListSyncableIntegrationsUseCase {
  public constructor(private readonly integrationRepository: IntegrationRepository) {}

  public async execute(): Promise<Integration[]> {
    return this.integrationRepository.listSyncableAcrossCompanies();
  }
}
