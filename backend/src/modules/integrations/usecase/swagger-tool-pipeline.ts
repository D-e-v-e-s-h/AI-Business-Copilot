import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { GeneratedTool } from "../domain/entities/generated-tool.entity.js";
import type { ToolVectorIndexer } from "../domain/ports/tool-vector-indexer.js";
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

export type LoadedSwaggerDocument = {
  document: OpenApiDocument;
  swaggerHash: string;
};

/**
 * The Swagger → validate → hash → extract operations → build tools → store
 * tools pipeline, shared by the two callers that need it:
 *
 *  - `GenerateToolsUseCase` (M9) — an explicit user action that always
 *    regenerates, so it runs `load()` then `generateAndStore()` unconditionally.
 *  - `SwaggerSyncUseCase` (M18) — a scheduled check that runs `load()`, compares
 *    the hash against the stored one, and calls `generateAndStore()` only when
 *    the document actually changed.
 *
 * Splitting at exactly this seam is what lets the sync path decide *after*
 * hashing whether to regenerate, without downloading the document a second
 * time.
 *
 * This is a shared application-layer collaborator, not a Service layer between
 * controller and use case (frozen rule 24): it sits *below* two use cases and
 * exists to remove duplication between them, and it depends only on the two
 * ports the use cases already inject.
 */
export class SwaggerToolPipeline {
  public constructor(
    private readonly swaggerFetcher: SwaggerFetcher,
    private readonly toolCacheRepository: ToolCacheRepository,
    private readonly toolVectorIndexer?: ToolVectorIndexer
  ) {}

  /**
   * Download → validate → hash. Failures become `400 VALIDATION_ERROR`, the
   * closest fit in the frozen error-code set (there is no external-dependency
   * code); `SwaggerSyncUseCase` catches these rather than surfacing them over
   * HTTP, since it runs in a worker.
   */
  public async load(swaggerUrl: string): Promise<LoadedSwaggerDocument> {
    const rawDocument = await this.download(swaggerUrl);
    const document = this.parse(rawDocument);

    return { document, swaggerHash: computeSwaggerHash(document) };
  }

  /**
   * Extract operations → build tools → store the complete set.
   *
   * Storage is a full-set replacement (the Redis key is overwritten), which is
   * the frozen reconciliation model: a regenerated set is the new truth, an
   * operation removed from the Swagger disappears with it, and unchanged
   * operations keep their identity because toolIds are deterministic.
   *
   * Milestone 24: the tool set's embeddings are rebuilt from the same set, in
   * the same full-set-replacement style, so both callers — the explicit
   * "Generate Tools" action (M9) and the scheduled Swagger sync (M18) — keep
   * Hybrid Tool Search current without either of them knowing that vectors
   * exist. Tools are stored *first* and the indexer never rejects, so an
   * embedding failure can neither fail nor roll back a generation that has
   * already succeeded; the application is simply left ranking on keywords until
   * the next sync or the lazy backfill re-indexes it.
   */
  public async generateAndStore(document: OpenApiDocument, applicationId: string): Promise<GeneratedTool[]> {
    const tools = buildTools(extractOperations(document), applicationId);

    await this.toolCacheRepository.storeTools(applicationId, tools);
    await this.toolVectorIndexer?.index(applicationId, tools);

    return tools;
  }

  private async download(swaggerUrl: string): Promise<unknown> {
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

  private parse(rawDocument: unknown): OpenApiDocument {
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
