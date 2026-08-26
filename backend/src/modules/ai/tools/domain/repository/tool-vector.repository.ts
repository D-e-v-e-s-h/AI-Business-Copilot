/**
 * One application's stored tool embeddings.
 *
 * `model` and `dimensions` travel with the vectors so a configuration change is
 * detectable: a set produced by another model or at another length is not
 * comparable to the current query vector, and is discarded rather than scored.
 *
 * `vectors` is keyed by `toolId`. It is deliberately NOT required to match the
 * live tool set — Milestone 18's deterministic tool ids make the join between
 * the two stable, so a vector whose tool no longer exists is simply unreachable
 * and a tool with no vector is simply ranked by keywords alone. That is what
 * removes the need for a fingerprint, a version stamp or a two-phase write
 * between the tool key and the vector key.
 */
export type ToolVectorSet = {
  model: string;
  dimensions: number;
  vectors: Map<string, Float32Array>;
};

/**
 * Stored separately from `tools:<applicationId>` (Milestone 9/10) rather than
 * inside the tool documents, for two reasons: the `GeneratedTool` metadata
 * shape is frozen, and the tool key is read on *every* tool execution, where
 * carrying hundreds of kilobytes of float data would be pure cost.
 *
 * Every method is application-scoped. Tools are never resolved across
 * applications (Chapter 8 "Verify tool belongs to current application"), and
 * neither are their vectors.
 */
export interface ToolVectorRepository {
  get(applicationId: string): Promise<ToolVectorSet | null>;
  /** Registers (or fully replaces) the vector set for an application. */
  save(applicationId: string, vectorSet: ToolVectorSet): Promise<void>;
  removeByApplication(applicationId: string): Promise<void>;
}
