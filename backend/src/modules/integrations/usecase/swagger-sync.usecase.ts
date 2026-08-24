import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import { isSyncableIntegrationStatus, type Integration } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";
import type { LoadedSwaggerDocument, SwaggerToolPipeline } from "./swagger-tool-pipeline.js";

export type SwaggerSyncStatus = "UNCHANGED" | "REGENERATED" | "SKIPPED";

export type SwaggerSyncResult = {
  status: SwaggerSyncStatus;
  companyId: string;
  integrationId: string;
  /** Tools in the regenerated set; null unless the status is REGENERATED. */
  toolCount: number | null;
};

/**
 * One integration's Swagger change detection —
 * Architecture_Design.excalidraw "Swagger Change Detection Flow Diagram":
 *
 *   Download Swagger/OpenAPI → Validate Swagger → Generate Swagger Hash
 *     → Compare with Stored Hash
 *         ├── Hash Same    → Update lastSyncedAt → Stop
 *         └── Hash Changed → Generate LangGraph Tools → Store Tools (Redis)
 *                          → Update Swagger Hash → Update lastSyncedAt
 *
 * The document is downloaded exactly once: `SwaggerToolPipeline.load()` returns
 * both the parsed document and its hash, so the comparison happens after the
 * download and regeneration reuses the document already in hand.
 *
 * Frozen rule 12/13 live here: tools are regenerated only when the hash
 * actually differs, never merely because a sync ran or the server restarted.
 *
 * Activity log and notification steps are deferred (no such module exists),
 * matching how Milestone 9 deferred the same two steps of the manual flow.
 */
export class SwaggerSyncUseCase {
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly pipeline: SwaggerToolPipeline
  ) {}

  public async execute(companyId: string, integrationId: string): Promise<SwaggerSyncResult> {
    // Tenant-scoped re-read: the worker runs without a request or a JWT, so
    // this is what re-establishes the isolation a REST path would have given
    // it. Another company's integration reads as absent.
    const integration = await this.integrationRepository.findById(companyId, integrationId);

    if (!integration) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    // The integration may have been deactivated between the scan and this job
    // running. The owner's newer intent wins: nothing is fetched or written.
    if (!isSyncableIntegrationStatus(integration.status)) {
      return this.result("SKIPPED", integration, null);
    }

    const loaded = await this.loadOrMarkFailed(integration);

    // A null stored hash means this ACTIVE integration has never had tools
    // generated, so there is nothing to compare against and the correct
    // outcome is an initial synchronization, not a "no change" no-op.
    const unchanged = integration.swaggerHash !== null && integration.swaggerHash === loaded.swaggerHash;

    if (unchanged) {
      // Hash Same → update lastSyncedAt → stop. The tool set is deliberately
      // left exactly as it is. Status still moves to ACTIVE: reaching this
      // point means the fetch and validation succeeded, so an integration that
      // had been marked FAILED has demonstrably recovered.
      await this.persistSuccess(integration, integration.swaggerHash);

      return this.result("UNCHANGED", integration, null);
    }

    let toolCount: number;

    try {
      const tools = await this.pipeline.generateAndStore(loaded.document, integration.integrationId);
      toolCount = tools.length;
    } catch (error) {
      await this.markFailed(integration);

      throw error;
    }

    await this.persistSuccess(integration, loaded.swaggerHash);

    return this.result("REGENERATED", integration, toolCount);
  }

  private async loadOrMarkFailed(integration: Integration): Promise<LoadedSwaggerDocument> {
    try {
      return await this.pipeline.load(integration.swaggerUrl);
    } catch (error) {
      await this.markFailed(integration);

      throw error;
    }
  }

  /**
   * A failed sync marks the integration FAILED so the owner can see that its
   * tools are stale (`GET /api/integrations/:integrationId/status` already
   * exposes `status` and `lastSyncedAt`), and the scheduler retries it on the
   * next cycle because FAILED is a syncable status.
   *
   * `lastSyncedAt` is deliberately left untouched: it records the last
   * *successful* synchronization, so a failure must not make stale tools look
   * freshly checked.
   *
   * A failure to write the FAILED marker must not mask what actually went
   * wrong, so the original error is always the one that propagates — and the
   * job's bounded retries will attempt the whole sync again anyway.
   */
  private async markFailed(integration: Integration): Promise<void> {
    try {
      await this.integrationRepository.update({
        ...integration,
        status: "FAILED",
        updatedAt: new Date().toISOString()
      });
    } catch {
      // Intentionally swallowed — see above.
    }
  }

  /**
   * A successful sync — changed or unchanged — advances `lastSyncedAt` and
   * leaves the integration ACTIVE, which is also what restores an integration
   * that had previously been marked FAILED.
   */
  private async persistSuccess(integration: Integration, swaggerHash: string | null): Promise<void> {
    const now = new Date().toISOString();

    await this.integrationRepository.update({
      ...integration,
      swaggerHash,
      status: "ACTIVE",
      lastSyncedAt: now,
      updatedAt: now
    });
  }

  private result(status: SwaggerSyncStatus, integration: Integration, toolCount: number | null): SwaggerSyncResult {
    return {
      status,
      companyId: integration.companyId,
      integrationId: integration.integrationId,
      toolCount
    };
  }
}
