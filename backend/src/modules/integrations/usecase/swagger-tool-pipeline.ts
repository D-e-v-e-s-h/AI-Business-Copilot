import { logger, toErrorMessage } from "../../../config/logger.js";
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

  /**
   * Whether the application's generated tool set is still present in Redis —
   * Milestone 32, the "Refresh Redis Tool Cache" action the Excalidraw's
   * background-job table has named since the beginning.
   *
   * Three answers, and the difference between them is the whole point:
   *
   *  - `true` — the key exists. **An empty array counts.** A valid OpenAPI 3.x
   *    document with no operations legitimately generates zero tools (`paths`
   *    defaults to `{}` in `openapi-document.service.ts`, and
   *    `GenerateToolsUseCase` is tested for exactly that outcome), which stores
   *    `[]` under a key that is very much there. Reading emptiness as loss
   *    would put every such integration into a permanent
   *    re-download-and-regenerate loop, once every sync cycle, forever.
   *  - `false` — the key is absent, and nothing else can produce that. The
   *    write is a single atomic `SET` of one JSON string, so there is no
   *    partially-written state, and no code path deletes it. Absence therefore
   *    means the cache lost it: eviction, a flush, or a Redis restarted without
   *    persistence.
   *  - `null` — the lookup itself failed, which is *unknown*, not missing.
   *    Milestone 24 already drew this distinction for the vector half ("Redis
   *    was unreachable — re-indexing would not fix that, so no backfill"), and
   *    it holds twice over here: a regeneration triggered by an unreachable
   *    Redis would try to write the rebuilt set into that same unreachable
   *    Redis, and would then be marked FAILED for it.
   *
   * `ToolCacheRepository.getTools()` has existed since Milestone 9 and had no
   * caller until now. Its `GeneratedTool[] | null` return type already draws
   * precisely the present/absent distinction this needs, which is why the
   * recovery costs no new port, method, repository or key. Deliberately *not*
   * expressed over `ToolRegistryRepository.listByApplication()`, the other
   * reader of the same key: that one collapses `null` into `[]`, so it cannot
   * tell a lost registry from an empty one.
   *
   * The Redis failure is logged here rather than raised, because this is where
   * the reason is: the caller only needs to know that it could not find out.
   * Identifiers and `error.message` only, per the Milestone 28 rule — the same
   * shape `ToolVectorSearch` logs.
   */
  public async hasStoredTools(applicationId: string): Promise<boolean | null> {
    try {
      return (await this.toolCacheRepository.getTools(applicationId)) !== null;
    } catch (error) {
      logger.error("Tool registry lookup failed.", {
        action: "check stored tools",
        applicationId,
        errorMessage: toErrorMessage(error)
      });

      return null;
    }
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
