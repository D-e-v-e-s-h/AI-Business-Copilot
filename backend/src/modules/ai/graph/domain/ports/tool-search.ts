import type { CancellationOptions } from "../../../../../shared/types/cancellation.js";
import type { Tool } from "../../../tools/domain/entities/tool.entity.js";
import type { ToolSearchFilter } from "../../../tools/domain/repository/tool-registry.repository.js";

/**
 * Connects the workflow to the Tool Registry. Deliberately the same shape as
 * `SearchToolsUseCase.execute`, so the composition root can wire the real use
 * case straight through.
 *
 * Milestone 24 made this the Excalidraw's "Hybrid Tool Search" node in
 * substance rather than in name: the filter's `query` is now ranked by keyword
 * overlap fused with vector similarity and capped at a fixed K, where it was
 * previously a substring test that returned either nothing or everything.
 *
 * The graph deliberately does not know which half of the hybrid produced the
 * ranking, whether embeddings exist, or whether any vector store is configured
 * — Chapter 8: "LangGraph should depend on the Tool Registry interface rather
 * than a specific search implementation."
 */
export interface ToolSearchPort {
  execute(applicationId: string, filter: ToolSearchFilter, options?: CancellationOptions): Promise<Tool[]>;
}
