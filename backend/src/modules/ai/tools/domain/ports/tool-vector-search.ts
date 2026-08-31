import type { CancellationOptions } from "../../../../../shared/types/cancellation.js";
import type { Tool } from "../entities/tool.entity.js";

/**
 * The result of asking for a vector ranking.
 *
 * `ranking` is toolIds best-first, restricted to the tools that were offered.
 * `null` means vector ranking could not be produced at all, and the caller must
 * fall back to keyword-only ranking.
 *
 * `missingVectors` distinguishes the two reasons a ranking can be absent, which
 * is what stops the lazy backfill from firing pointlessly:
 *
 *  - `true`  — this application has no usable stored vectors (never indexed, or
 *              indexed under a different model/dimension configuration). A
 *              backfill would fix it, so one is scheduled.
 *  - `false` — the vectors exist but the ranking failed anyway (the embedding
 *              call for the *query* failed, Redis was unreachable, the stored
 *              blob was unreadable). Re-indexing would not help, so nothing is
 *              scheduled.
 */
export type ToolVectorRanking = {
  ranking: string[] | null;
  missingVectors: boolean;
};

/**
 * The vector half of Hybrid Tool Search, kept behind a port so
 * `SearchToolsUseCase` depends on the capability rather than on Redis, on the
 * OpenAI SDK, or on whether embeddings are configured at all — Chapter 8:
 * "LangGraph should depend on the Tool Registry interface rather than a
 * specific search implementation."
 *
 * Neither method may reject. Vector search is an optimisation layered over a
 * tool registry that already works without it, so every failure inside it
 * degrades the ranking and nothing else. That guarantee is implemented once, in
 * `ToolVectorSearch`, rather than as a `try`/`catch` at each call site — the
 * same shape as the `ActivityLogger` (M20) and `Notifier` (M21) contracts.
 */
export interface ToolVectorSearchPort {
  /** Never rejects: an unavailable ranking is reported, not thrown. */
  rank(
    applicationId: string,
    query: string,
    tools: readonly Tool[],
    options?: CancellationOptions
  ): Promise<ToolVectorRanking>;

  /**
   * Embeds and stores the application's tool set, replacing any existing set.
   * Never rejects: a failure leaves the application with no vectors (and
   * therefore keyword-only ranking), never with a stale or partial set.
   *
   * Deliberately **not** cancellable — Milestone 37. This is the lazy backfill,
   * which `SearchToolsUseCase` fires and does not await precisely because the
   * current turn is already committed to keyword-only ranking. Handing it the
   * turn's deadline would abort a half-written index for a turn that was never
   * waiting on it, which is the opposite of what the backfill is for.
   */
  index(applicationId: string, tools: readonly Tool[]): Promise<void>;
}
