import type { ActivityLogger } from "../../activity-logs/domain/ports/activity-logger.js";
import type { Notifier } from "../../notifications/domain/ports/notifier.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { GeneratedTool } from "../domain/entities/generated-tool.entity.js";
import type { Integration } from "../domain/entities/integration.entity.js";
import type { ToolVectorIndexer } from "../domain/ports/tool-vector-indexer.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";
import type { SwaggerFetcher } from "../domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "../domain/repository/tool-cache.repository.js";
import { SwaggerToolPipeline } from "./swagger-tool-pipeline.js";

export type GenerateToolsResult = {
  integration: Integration;
  tools: GeneratedTool[];
};

/**
 * Generate Tools → Download Swagger → Validate OpenAPI → Generate LangGraph Tools
 * → Store Tools (Redis) → Generate Swagger Hash → Update Integration (Status =
 * ACTIVE) → Create Activity Log → Create Notification — Architecture_Design.
 * excalidraw "Integration Sequence Diagram". The activity log step landed in
 * Milestone 20 and the notification step in Milestone 21, so this flow is now
 * implemented end to end.
 *
 * This is the *explicit user action*, so it always regenerates: the owner
 * clicking "Generate Tools" is an instruction, not a question, and the stored
 * hash is deliberately not consulted here. Conditional, hash-driven
 * regeneration is the scheduled path (`SwaggerSyncUseCase`, Milestone 18);
 * both share `SwaggerToolPipeline` so neither duplicates the download,
 * validation, hashing or tool-building logic.
 */
export class GenerateToolsUseCase {
  private readonly pipeline: SwaggerToolPipeline;

  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    swaggerFetcher: SwaggerFetcher,
    toolCacheRepository: ToolCacheRepository,
    private readonly activityLogger?: ActivityLogger,
    private readonly notifier?: Notifier,
    toolVectorIndexer?: ToolVectorIndexer
  ) {
    this.pipeline = new SwaggerToolPipeline(swaggerFetcher, toolCacheRepository, toolVectorIndexer);
  }

  public async execute(companyId: string, integrationId: string, userId: string): Promise<GenerateToolsResult> {
    const integration = await this.integrationRepository.findById(companyId, integrationId);

    if (!integration) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    const { document, swaggerHash } = await this.pipeline.load(integration.swaggerUrl);
    const tools = await this.pipeline.generateAndStore(document, integration.integrationId);

    const now = new Date().toISOString();
    const updated: Integration = {
      ...integration,
      swaggerHash,
      status: "ACTIVE",
      lastSyncedAt: now,
      updatedAt: now
    };

    await this.integrationRepository.update(updated);

    // Excalidraw trigger table: "Tools Generated → Create activity log", and
    // the "Create Activity Log" node the Integration Sequence Diagram places
    // right after "Update Integration (Status = ACTIVE)" — the step Milestone 9
    // deferred. Only the *explicit user action* is logged here; the Milestone 18
    // scheduled Swagger sync regenerates tools with no user present and its own
    // deferred log node, which stays out of scope.
    //
    // The tool *count* is recorded, never the tools themselves: their endpoints
    // and parameters describe the customer's API surface and do not belong in
    // an audit document (decision D4).
    await this.activityLogger?.record({
      companyId: updated.companyId,
      userId,
      action: "GENERATE",
      resource: "TOOL",
      resourceId: updated.integrationId,
      metadata: {
        applicationName: updated.applicationName,
        toolCount: tools.length,
        status: updated.status
      }
    });

    // Excalidraw notification trigger table: "Tools Generated → Notify the user
    // that AI tools are ready", and the "Create Notification" node the
    // Integration Sequence Diagram places right after "Create Activity Log".
    // Milestone 21 decision D1 — the recipient is the acting user, so only this
    // explicit user action notifies; the Milestone 18 scheduled sync regenerates
    // tools with no user present and its notification stays deferred (decision
    // D3) along with its activity log (decision D8).
    //
    // The tool *count* is mentioned, never the tools themselves — their
    // endpoints describe the customer's API surface, the same rule as the audit
    // metadata above.
    await this.notifier?.notify({
      companyId: updated.companyId,
      userId,
      message: `AI tools are ready for "${updated.applicationName}" — ${tools.length} tools were generated.`
    });

    return { integration: updated, tools };
  }
}
