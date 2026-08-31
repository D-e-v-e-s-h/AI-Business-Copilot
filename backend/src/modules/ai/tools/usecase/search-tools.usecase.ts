import type { CancellationOptions } from "../../../../shared/types/cancellation.js";
import { TOOL_SEARCH_TOP_K } from "../domain/constants/tool-search.constants.js";
import type { Tool } from "../domain/entities/tool.entity.js";
import type { ToolVectorSearchPort } from "../domain/ports/tool-vector-search.js";
import type { ToolRegistryRepository, ToolSearchFilter } from "../domain/repository/tool-registry.repository.js";
import { rankToolsByKeywordOverlap } from "../domain/services/keyword-rank.service.js";
import { fuseRankings } from "../domain/services/rank-fusion.service.js";

/**
 * Hybrid Tool Search (Milestone 24) — the Excalidraw LangGraph node of that
 * name, and Chapter 8's "Keyword / Metadata Search + Vector Similarity Search →
 * Top Matching Tools → OpenAI selects the best tool".
 *
 * Before this milestone the node was a stub: it matched the user's entire
 * message as a substring of a tool's metadata, which essentially never
 * succeeded, so the workflow fell back to handing OpenAI Tool Selection the
 * application's *complete* tool set on every SINGLE_TOOL turn.
 *
 * The pipeline is now:
 *
 *   registry (exact metadata filter)
 *     → keyword ranking (token overlap)
 *     → vector ranking  (cosine similarity, when available)
 *     → Reciprocal Rank Fusion
 *     → top K
 *
 * Chapter 8 requires that "LangGraph should depend on the Tool Registry
 * interface rather than a specific search implementation", which is why the
 * vector half arrives through a port and is optional: with no embeddings
 * configured, or with none stored yet, this use case still returns a ranked,
 * bounded candidate list.
 */
export class SearchToolsUseCase {
  /**
   * In-flight lazy backfills, keyed by applicationId.
   *
   * The guard collapses the burst that would otherwise occur when several
   * conversations in the same application search at once, before any of them
   * has finished writing vectors. It is per-process and deliberately not a
   * distributed lock: indexing is a full-set replacement of a deterministic
   * input, so the worst case across a fleet is a few duplicate embedding
   * batches that converge on the same result.
   */
  private readonly backfills = new Map<string, Promise<void>>();

  public constructor(
    private readonly toolRegistryRepository: ToolRegistryRepository,
    private readonly toolVectorSearch?: ToolVectorSearchPort
  ) {}

  public async execute(
    applicationId: string,
    filter: ToolSearchFilter,
    options?: CancellationOptions
  ): Promise<Tool[]> {
    const { query, ...metadataFilter } = filter;
    const candidates = await this.toolRegistryRepository.search(applicationId, metadataFilter);
    const trimmedQuery = query?.trim() ?? "";

    // No query means "list what matches this metadata filter" — a browse, not a
    // search. Ranking and the top-K cap would both be meaningless, and callers
    // that ask for everything must keep getting everything.
    if (trimmedQuery.length === 0 || candidates.length === 0) {
      return candidates;
    }

    const keywordRanking = rankToolsByKeywordOverlap(candidates, trimmedQuery);
    const vectorRanking = await this.rankByVectors(applicationId, trimmedQuery, candidates, options);

    const rankings = vectorRanking ? [keywordRanking, vectorRanking] : [keywordRanking];
    const fused = fuseRankings(rankings);

    return this.take(candidates, fused);
  }

  /**
   * Waits for any lazy backfill this use case started.
   *
   * Backfills are deliberately not awaited by `execute` (see `scheduleBackfill`),
   * so this exists for the two callers that need to know when the background
   * work has settled: tests, which must be deterministic without timers, and a
   * graceful shutdown that would rather not abandon a half-written index.
   */
  public async whenBackfillsSettle(): Promise<void> {
    await Promise.allSettled([...this.backfills.values()]);
  }

  private async rankByVectors(
    applicationId: string,
    query: string,
    candidates: readonly Tool[],
    options?: CancellationOptions
  ): Promise<string[] | null> {
    if (!this.toolVectorSearch) {
      return null;
    }

    // Contractually never rejects; `.catch` is belt-and-braces so a future
    // implementation of the port cannot turn a ranking failure into a failed
    // chat turn.
    const { ranking, missingVectors } = await this.toolVectorSearch
      // Milestone 37. The signal reaches the query embedding — an OpenAI call
      // the turn is waiting on — but deliberately not `scheduleBackfill` below,
      // which is fire-and-forget and outlives the turn by design.
      .rank(applicationId, query, candidates, options)
      .catch(() => ({ ranking: null, missingVectors: false }));

    if (missingVectors) {
      this.scheduleBackfill(applicationId, candidates);
    }

    return ranking;
  }

  /**
   * Lazy backfill for tool sets generated before Milestone 24 — and, for free,
   * for any application whose indexing previously failed.
   *
   * Deliberately fire-and-forget. The current chat turn is already committed to
   * keyword-only ranking (that is precisely why there are no vectors to rank
   * with), so awaiting the embedding round-trip would add latency to the turn
   * without changing its answer. The next turn finds the vectors in place.
   *
   * The promise is stored, never awaited here, and `.catch`-ed so it can never
   * become an unhandled rejection or surface in the caller's turn — `index` is
   * contractually never-rejecting, and this holds even if that ever changes.
   */
  private scheduleBackfill(applicationId: string, tools: readonly Tool[]): void {
    if (!this.toolVectorSearch || this.backfills.has(applicationId)) {
      return;
    }

    const snapshot = [...tools];
    const backfill = this.toolVectorSearch
      .index(applicationId, snapshot)
      .catch(() => undefined)
      .finally(() => {
        this.backfills.delete(applicationId);
      });

    this.backfills.set(applicationId, backfill);
  }

  /**
   * Rebuilds fused toolIds back into tools, capped at K.
   *
   * A tool that reached neither ranking is appended after those that did, so
   * fusion never *shrinks* the candidate set below what a K-sized prompt can
   * carry: a query whose tokens match nothing and whose embeddings are
   * unavailable still gives OpenAI Tool Selection something to reason over,
   * which is the one useful property of the pre-Milestone-24 fallback. The
   * difference is that it is now bounded by K instead of being the entire
   * registry.
   */
  private take(candidates: readonly Tool[], fusedToolIds: readonly string[]): Tool[] {
    const byId = new Map(candidates.map((tool) => [tool.toolId, tool]));
    const ranked = fusedToolIds.flatMap((toolId) => {
      const tool = byId.get(toolId);

      return tool ? [tool] : [];
    });

    const rankedIds = new Set(ranked.map((tool) => tool.toolId));
    const unranked = candidates.filter((tool) => !rankedIds.has(tool.toolId));

    return [...ranked, ...unranked].slice(0, TOOL_SEARCH_TOP_K);
  }
}
