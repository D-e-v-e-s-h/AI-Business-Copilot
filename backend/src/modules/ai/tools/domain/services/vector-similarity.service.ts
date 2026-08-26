/**
 * Pure vector maths for the similarity half of Hybrid Tool Search.
 *
 * Similarity is computed in this process rather than by a vector database.
 * Milestone 24 decision 1: the tool registry already loads the whole
 * application's tool set into memory on every search, one Swagger document
 * yields tens to low hundreds of tools, and a dot product over a few hundred
 * 256-element vectors is negligible next to the OpenAI calls surrounding it —
 * so an approximate-nearest-neighbour index would add a hard infrastructure
 * dependency (RediSearch/Redis Stack) and a whole command surface to fake in
 * tests, in exchange for nothing at this scale.
 */

/**
 * Scales a vector to unit length so cosine similarity reduces to a plain dot
 * product at query time.
 *
 * Applied at *write* time, so the per-turn work is one multiply-add per
 * dimension and no norms are recomputed. Returns `null` for a vector that
 * cannot be normalised — a zero vector, or one containing a non-finite value —
 * rather than propagating `NaN` into a ranking, where it would sort
 * unpredictably instead of being recognised as unusable.
 *
 * Vectors from OpenAI's v3 models arrive unit-length at their native size, but
 * a vector shortened through the `dimensions` parameter does not, so this is
 * required rather than defensive.
 */
export const normalizeVector = (vector: Float32Array): Float32Array | null => {
  let sumOfSquares = 0;

  for (const value of vector) {
    if (!Number.isFinite(value)) {
      return null;
    }

    sumOfSquares += value * value;
  }

  if (sumOfSquares <= 0) {
    return null;
  }

  const magnitude = Math.sqrt(sumOfSquares);
  const normalized = new Float32Array(vector.length);

  for (let index = 0; index < vector.length; index += 1) {
    normalized[index] = vector[index]! / magnitude;
  }

  return normalized;
};

/** Cosine similarity for unit vectors. Mismatched lengths score 0, never throw. */
export const dotProduct = (left: Float32Array, right: Float32Array): number => {
  if (left.length !== right.length) {
    return 0;
  }

  let total = 0;

  for (let index = 0; index < left.length; index += 1) {
    total += left[index]! * right[index]!;
  }

  return Number.isFinite(total) ? total : 0;
};

/**
 * Ranks the given toolIds against a query vector, best-first.
 *
 * The join is by toolId against the *live* tool set the caller passed in, which
 * is what makes a stale vector set harmless: a vector whose tool no longer
 * exists is never looked up, and a tool with no vector is simply omitted here
 * and left to the keyword half. Ordering is deterministic — similarity
 * descending, then toolId ascending — so equal scores never reorder between
 * runs.
 */
export const rankToolIdsBySimilarity = (
  toolIds: readonly string[],
  vectors: ReadonlyMap<string, Float32Array>,
  queryVector: Float32Array
): string[] => {
  const scored = toolIds
    .map((toolId) => {
      const vector = vectors.get(toolId);

      return vector ? { toolId, score: dotProduct(vector, queryVector) } : null;
    })
    .filter((entry): entry is { toolId: string; score: number } => entry !== null);

  scored.sort((left, right) => right.score - left.score || left.toolId.localeCompare(right.toolId));

  return scored.map((entry) => entry.toolId);
};
