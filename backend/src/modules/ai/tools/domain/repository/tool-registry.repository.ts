import type { Tool } from "../entities/tool.entity.js";

export type ToolSearchFilter = {
  keyword?: string;
  method?: string;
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
  search(applicationId: string, filter: ToolSearchFilter): Promise<Tool[]>;
  removeByApplication(applicationId: string): Promise<void>;
}
