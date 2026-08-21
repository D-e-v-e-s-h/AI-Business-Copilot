import type { Tool } from "../domain/entities/tool.entity.js";
import type { ToolRegistryRepository, ToolSearchFilter } from "../domain/repository/tool-registry.repository.js";

/**
 * Basic metadata filtering (keyword substring against name/description/keywords,
 * exact method match) — NOT the hybrid keyword+vector similarity search or OpenAI
 * tool selection described for LangGraph in PROJECT_CONTEXT.md Chapter 8, which is
 * later-milestone work.
 */
export class SearchToolsUseCase {
  public constructor(private readonly toolRegistryRepository: ToolRegistryRepository) {}

  public async execute(applicationId: string, filter: ToolSearchFilter): Promise<Tool[]> {
    return this.toolRegistryRepository.search(applicationId, filter);
  }
}
