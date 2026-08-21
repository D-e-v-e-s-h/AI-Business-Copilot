import type { Tool } from "../../../tools/domain/entities/tool.entity.js";
import type { ToolSearchFilter } from "../../../tools/domain/repository/tool-registry.repository.js";

/**
 * Connects the workflow to the Milestone 10 Tool Registry. Deliberately the
 * same shape as `SearchToolsUseCase.execute` (application-scoped keyword
 * search) so the composition root can wire the real use case straight through
 * — no hybrid/vector search, matching Milestone 10's explicit scope and this
 * milestone's exclusion list.
 */
export interface ToolSearchPort {
  execute(applicationId: string, filter: ToolSearchFilter): Promise<Tool[]>;
}
