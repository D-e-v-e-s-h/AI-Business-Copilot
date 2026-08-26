import type { Tool } from "../entities/tool.entity.js";

/**
 * What the *storage* layer can decide by itself: an exact metadata match.
 *
 * Relevance ranking is deliberately not here. Milestone 24 moved it up into
 * `SearchToolsUseCase`, because ranking now needs an embedding model and a
 * vector set, which a tool-registry repository has no business knowing about.
 */
export type ToolMetadataFilter = {
  method?: string;
};

/**
 * What a *caller* asks the Tool Registry for.
 *
 * `query` is the user's natural-language message. Before Milestone 24 this
 * field was named `keyword` and was matched as a case-insensitive substring of
 * the tool's concatenated metadata — which a whole sentence essentially never
 * satisfies, so the search returned nothing and the workflow fell back to the
 * complete tool set. It is now ranked by token overlap and vector similarity;
 * the rename is deliberate, so no caller keeps the old field name while getting
 * materially different behaviour.
 */
export type ToolSearchFilter = ToolMetadataFilter & {
  query?: string;
};

/**
 * All lookups are scoped to a single applicationId, never global — tools must
 * never be resolved across applications. This mirrors the frozen "Tool Security"
 * rule (PROJECT_CONTEXT.md Chapter 8: "Verify tool belongs to current application")
 * and matches how tools are actually consumed downstream: LangGraph always
 * operates within one applicationId per conversation.
 */
export interface ToolRegistryRepository {
  /** Registers (or fully replaces) the tool set for an application. */
  registerTools(applicationId: string, tools: readonly Tool[]): Promise<void>;
  listByApplication(applicationId: string): Promise<Tool[]>;
  getById(applicationId: string, toolId: string): Promise<Tool | null>;
  /** The candidate set for ranking: exact metadata filtering only. */
  search(applicationId: string, filter: ToolMetadataFilter): Promise<Tool[]>;
  removeByApplication(applicationId: string): Promise<void>;
}
