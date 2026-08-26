/**
 * Milestone 24 — Hybrid Tool Search tuning constants.
 *
 * Frozen by decision rather than configurable: both numbers change the *shape*
 * of what OpenAI Tool Selection reasons over, so they belong with the algorithm
 * and its tests, not in an environment file where they could drift per
 * deployment.
 */

/**
 * How many tools survive fusion and reach OpenAI Tool Selection.
 *
 * This cap is the point of the milestone. Before Milestone 24 the whole
 * application tool set went into the selection prompt on every SINGLE_TOOL
 * turn, so prompt size and selection difficulty grew with the customer's
 * Swagger document. Eight comfortably exceeds the number of tools plausibly
 * relevant to one user intent while keeping the prompt constant regardless of
 * how many operations the document declares.
 *
 * An application with eight or fewer tools is reordered but never narrowed, so
 * small customers see no change in which tools are considered.
 */
export const TOOL_SEARCH_TOP_K = 8;

/**
 * The `k` of Reciprocal Rank Fusion (`score = Σ 1 / (k + rank)`), at its
 * standard value.
 *
 * RRF is used instead of a weighted score sum because the two rankings are not
 * on comparable scales — one counts matching tokens, the other is a cosine
 * similarity — and RRF consumes only positions, so no normalisation has to be
 * invented. A larger k flattens the contribution of the top positions; 60 is
 * the value the technique is normally published with and keeps a tool that
 * ranks well in *both* lists ahead of one that only tops a single list.
 */
export const RECIPROCAL_RANK_FUSION_K = 60;
