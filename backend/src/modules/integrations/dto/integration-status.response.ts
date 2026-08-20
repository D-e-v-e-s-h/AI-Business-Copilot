import type { IntegrationStatus } from "../domain/entities/integration.entity.js";
import type { IntegrationStatusResult } from "../usecase/get-integration-status.usecase.js";

export interface IntegrationStatusResponse {
  integrationId: string;
  status: IntegrationStatus;
  lastSyncedAt: string | null;
}

export const toIntegrationStatusResponse = (result: IntegrationStatusResult): IntegrationStatusResponse => ({
  integrationId: result.integrationId,
  status: result.status,
  lastSyncedAt: result.lastSyncedAt
});
