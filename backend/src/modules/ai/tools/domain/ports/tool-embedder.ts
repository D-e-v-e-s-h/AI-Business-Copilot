import type { CancellationOptions } from "../../../../../shared/types/cancellation.js";

/**
 * Turns text into embedding vectors. Implemented in infrastructure by
 * `OpenAiToolEmbedder`; the domain and use cases never import the OpenAI SDK.
 *
 * `model` and `dimensions` are exposed because they are stored alongside the
 * vectors: a vector produced by a different model, or at a different length, is
 * not comparable to a query vector produced by the current configuration, so
 * the stored set records what made it and a mismatch is detected rather than
 * silently scored as noise.
 *
 * Vectors are returned exactly as the provider produced them — normalisation is
 * a pure domain concern (`vector-similarity.service.ts`), not the adapter's.
 *
 * `embed` MAY reject. Every caller treats a rejection as "vector ranking is
 * unavailable for this turn" and degrades to keyword-only ranking; no caller
 * lets it fail a chat turn or a tool generation.
 */
export interface ToolEmbedder {
  readonly model: string;
  readonly dimensions: number;

  /** One vector per input text, in the same order. */
  embed(texts: readonly string[], options?: CancellationOptions): Promise<Float32Array[]>;
}
