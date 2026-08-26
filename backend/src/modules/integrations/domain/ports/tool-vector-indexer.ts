import type { GeneratedTool } from "../entities/generated-tool.entity.js";

/**
 * Milestone 24 — the Swagger tool pipeline's view of tool embedding.
 *
 * A narrow port shaped like `ToolVectorSearch.index`, declared here in the
 * integrations domain rather than imported from `modules/ai/tools`, so tool
 * generation depends on the capability and not on the Tool Registry module, its
 * Redis vector store or the OpenAI SDK. The composition root supplies the real
 * implementation — the same pattern Milestone 12/14/15 used for
 * `ApplicationLookup`, `IntegrationLookup` and `ToolExecutionPort`.
 *
 * `index` never rejects. Tools are the deliverable of this flow; their
 * embeddings are an optimisation for a later chat turn, so a failure to embed
 * must never fail — or roll back — a tool generation that has otherwise
 * succeeded. It is optional at every call site for the same reason.
 */
export interface ToolVectorIndexer {
  index(applicationId: string, tools: readonly GeneratedTool[]): Promise<void>;
}
