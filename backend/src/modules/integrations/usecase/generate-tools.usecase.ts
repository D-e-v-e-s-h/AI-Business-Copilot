import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { GeneratedTool } from "../domain/entities/generated-tool.entity.js";
import type { Integration } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";
import type { SwaggerFetcher } from "../domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "../domain/repository/tool-cache.repository.js";
import {
  extractOperations,
  InvalidOpenApiDocumentError,
  parseOpenApiDocument,
  type OpenApiDocument
} from "../domain/services/openapi-document.service.js";
import { computeSwaggerHash } from "../domain/services/swagger-hash.service.js";
import { buildTools } from "../domain/services/tool-generator.service.js";

export type GenerateToolsResult = {
  integration: Integration;
  tools: GeneratedTool[];
};

/**
 * Generate Tools → Download Swagger → Validate OpenAPI → Generate LangGraph Tools
 * → Store Tools (Redis) → Generate Swagger Hash → Update Integration (Status =
 * ACTIVE) — Architecture_Design.excalidraw "Integration Sequence Diagram".
 * Activity log / notification steps are out of scope for this milestone.
 */
export class GenerateToolsUseCase {
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly swaggerFetcher: SwaggerFetcher,
    private readonly toolCacheRepository: ToolCacheRepository
  ) {}

  public async execute(companyId: string, integrationId: string): Promise<GenerateToolsResult> {
    const integration = await this.integrationRepository.findById(companyId, integrationId);

    if (!integration) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    const rawDocument = await this.downloadSwaggerDocument(integration.swaggerUrl);
    const document = this.parseDocument(rawDocument);

    const swaggerHash = computeSwaggerHash(document);
    const operations = extractOperations(document);
    const tools = buildTools(operations, integration.integrationId);

    await this.toolCacheRepository.storeTools(integration.integrationId, tools);

    const now = new Date().toISOString();
    const updated: Integration = {
      ...integration,
      swaggerHash,
      status: "ACTIVE",
      lastSyncedAt: now,
      updatedAt: now
    };

    await this.integrationRepository.update(updated);

    return { integration: updated, tools };
  }

  private async downloadSwaggerDocument(swaggerUrl: string): Promise<unknown> {
    try {
      return await this.swaggerFetcher.fetch(swaggerUrl);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to download the Swagger/OpenAPI document.";
      throw new AppError(
        `Failed to download the Swagger/OpenAPI document: ${message}`,
        400,
        ERROR_CODES.VALIDATION_ERROR
      );
    }
  }

  private parseDocument(rawDocument: unknown): OpenApiDocument {
    try {
      return parseOpenApiDocument(rawDocument);
    } catch (error) {
      if (error instanceof InvalidOpenApiDocumentError) {
        throw new AppError(error.message, 400, ERROR_CODES.VALIDATION_ERROR);
      }

      throw error;
    }
  }
}
