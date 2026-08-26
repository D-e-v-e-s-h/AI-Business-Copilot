import { RECIPROCAL_RANK_FUSION_K } from "../constants/tool-search.constants.js";

/**
 * Reciprocal Rank Fusion — `score(id) = Σ 1 / (k + rank)` over every input
 * ranking that contains the id, with `rank` counted from 1.
 *
 * Chosen over a weighted score sum because the two halves of Hybrid Tool Search
 * are not on comparable scales: the keyword half counts matching tokens (a
 * small integer) and the vector half produces a cosine similarity (roughly
 * -1..1, in practice clustered high). Combining those directly would require
 * inventing a normalisation for each and a weighting between them, and both
 * would silently need retuning whenever the embedding model changed. RRF reads
 * only positions, so it needs neither.
 *
 * An id present in both rankings accumulates from both, which is exactly the
 * intended behaviour: agreement between an exact token match and semantic
 * similarity is the strongest signal available, and it outranks a tool that
 * merely tops one list.
 *
 * A ranking may be empty (no keyword matched) or absent (embeddings
 * unavailable) — the caller simply passes fewer lists, and fusion of a single
 * list preserves that list's order.
 *
 * Ties are broken by id ascending so the output is a pure function of its
 * input.
 */
export const fuseRankings = (rankings: ReadonlyArray<readonly string[]>, k: number = RECIPROCAL_RANK_FUSION_K): string[] => {
  const scores = new Map<string, number>();

  for (const ranking of rankings) {
    ranking.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }

  return [...scores.entries()]
    .sort(([leftId, leftScore], [rightId, rightScore]) => rightScore - leftScore || leftId.localeCompare(rightId))
    .map(([id]) => id);
};
