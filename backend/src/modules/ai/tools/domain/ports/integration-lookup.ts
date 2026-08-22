import type { Integration } from "../../../../integrations/domain/entities/integration.entity.js";

/**
 * Resolves the Integration that owns a tool, so execution uses that
 * application's `baseApiUrl` and configured authentication.
 *
 * Deliberately the same shape as `GetIntegrationUseCase.execute`, which already
 * enforces tenant scoping and throws 404 NOT_FOUND for a missing or
 * cross-company applicationId (Milestone 8) — the composition root wires that
 * real use case straight through, exactly as the Chat module's
 * `ApplicationLookup` port does, instead of re-implementing tenant isolation.
 */
export interface IntegrationLookup {
  execute(companyId: string, applicationId: string): Promise<Integration>;
}
