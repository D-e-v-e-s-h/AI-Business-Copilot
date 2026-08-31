import { logger, toErrorMessage } from "../../../../config/logger.js";
import type { CancellationOptions } from "../../../../shared/types/cancellation.js";
import type { Tool } from "../domain/entities/tool.entity.js";
import type { ToolEmbedder } from "../domain/ports/tool-embedder.js";
import type { ToolVectorRanking, ToolVectorSearchPort } from "../domain/ports/tool-vector-search.js";
import type { ToolVectorRepository, ToolVectorSet } from "../domain/repository/tool-vector.repository.js";
import { buildToolEmbeddingText } from "../domain/services/tool-embedding-text.service.js";
import { normalizeVector, rankToolIdsBySimilarity } from "../domain/services/vector-similarity.service.js";

/**
 * The vector half of Hybrid Tool Search: embedding + storage + similarity,
 * composed behind the `ToolVectorSearchPort` contract.
 *
 * This is a shared application-layer collaborator rather than a Service layer
 * between controller and use case (frozen rule 24) — it sits *below*
 * `SearchToolsUseCase` and the Swagger tool pipeline, and exists so those two
 * do not each reimplement embed-and-store. Same shape and same reasoning as
 * `SwaggerToolPipeline` (Milestone 18).
 *
 * Neither method rejects. Tools are the product; their vectors are an
 * optimisation layered on top, so every failure in here degrades ranking and
 * nothing else — it must never fail a chat turn or a tool generation. The
 * guarantee is implemented once, here, so no call site needs its own
 * `try`/`catch` and a call site added later cannot start out unguarded. That is
 * the `ActivityLogger` (M20) / `Notifier` (M21) contract applied to search.
 *
 * Failures are surfaced through the existing `console` mechanism as identifiers
 * plus `error.message` only — never tool metadata, never the user's message,
 * matching the log-safety rule the Milestone 17 audit checks.
 */
export class ToolVectorSearch implements ToolVectorSearchPort {
  public constructor(
    private readonly toolVectorRepository: ToolVectorRepository,
    private readonly embedder: ToolEmbedder
  ) {}

  public async rank(
    applicationId: string,
    query: string,
    tools: readonly Tool[],
    options?: CancellationOptions
  ): Promise<ToolVectorRanking> {
    if (tools.length === 0 || query.trim().length === 0) {
      return { ranking: null, missingVectors: false };
    }

    let vectorSet: ToolVectorSet | null;

    try {
      vectorSet = await this.toolVectorRepository.get(applicationId);
    } catch (error) {
      this.log("read tool vectors", applicationId, error);

      // Redis was unreachable — re-indexing would not fix that, so no backfill.
      return { ranking: null, missingVectors: false };
    }

    // A set built by a different model, or at a different vector length, is not
    // comparable to the query vector this configuration produces. Treated as
    // absent rather than scored as noise, so a configuration change re-indexes
    // instead of quietly ranking at random.
    if (!vectorSet || vectorSet.model !== this.embedder.model || vectorSet.dimensions !== this.embedder.dimensions) {
      return { ranking: null, missingVectors: true };
    }

    if (vectorSet.vectors.size === 0) {
      return { ranking: null, missingVectors: true };
    }

    let queryVector: Float32Array | null;

    try {
      queryVector = normalizeVector((await this.embedder.embed([query], options))[0] ?? new Float32Array());
    } catch (error) {
      this.log("embed search query", applicationId, error);

      // The stored vectors are fine; this one call failed. Nothing to re-index.
      return { ranking: null, missingVectors: false };
    }

    if (!queryVector) {
      return { ranking: null, missingVectors: false };
    }

    return {
      ranking: rankToolIdsBySimilarity(
        tools.map((tool) => tool.toolId),
        vectorSet.vectors,
        queryVector
      ),
      missingVectors: false
    };
  }

  /**
   * Embed the application's tools and replace its stored vector set.
   *
   * Called from two places: the Swagger tool pipeline, immediately after a tool
   * set is generated or regenerated (Milestone 9 and Milestone 18 both flow
   * through it), and the lazy backfill in `SearchToolsUseCase` for tool sets
   * that predate Milestone 24.
   *
   * On failure the vector key is *deleted* rather than left as it was. The
   * stored set describes a tool set that no longer exists, and the honest state
   * is "no vectors" — which ranks on keywords and re-indexes itself — rather
   * than "stale vectors", which would rank confidently against tools that may
   * have been removed from the customer's Swagger.
   *
   * An empty tool set is the same case: the application has nothing to rank, so
   * its vectors are cleared rather than left describing the previous set.
   */
  public async index(applicationId: string, tools: readonly Tool[]): Promise<void> {
    try {
      if (tools.length === 0) {
        await this.toolVectorRepository.removeByApplication(applicationId);

        return;
      }

      const embeddings = await this.embedder.embed(tools.map((tool) => buildToolEmbeddingText(tool)));

      if (embeddings.length !== tools.length) {
        throw new Error("Embedder returned a different number of vectors than tools.");
      }

      const vectors = new Map<string, Float32Array>();

      tools.forEach((tool, position) => {
        // Normalised at write time so a chat turn only has to compute a dot
        // product. A vector that cannot be normalised is dropped, leaving that
        // one tool to the keyword half rather than poisoning the ranking.
        const vector = normalizeVector(embeddings[position]!);

        if (vector) {
          vectors.set(tool.toolId, vector);
        }
      });

      await this.toolVectorRepository.save(applicationId, {
        model: this.embedder.model,
        dimensions: this.embedder.dimensions,
        vectors
      });
    } catch (error) {
      this.log("index tool vectors", applicationId, error);

      await this.discard(applicationId);
    }
  }

  private async discard(applicationId: string): Promise<void> {
    try {
      await this.toolVectorRepository.removeByApplication(applicationId);
    } catch (error) {
      // Nothing further to do: the stale set will fail the model/dimension or
      // decode check, or simply rank against tools that no longer exist — both
      // of which the join in `rankToolIdsBySimilarity` already tolerates.
      this.log("discard tool vectors", applicationId, error);
    }
  }

  private log(action: string, applicationId: string, error: unknown): void {
    logger.error("Tool vector search failed.", {
      action,
      applicationId,
      errorMessage: toErrorMessage(error)
    });
  }
}
