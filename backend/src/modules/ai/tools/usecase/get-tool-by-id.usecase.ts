import type { Tool } from "../domain/entities/tool.entity.js";
import type { ToolRegistryRepository } from "../domain/repository/tool-registry.repository.js";

/**
 * Returns null (rather than throwing) when the tool is not found. The Tool
 * Registry has no HTTP boundary in this milestone, so it intentionally does not
 * carry an HTTP-flavored error taxonomy (AppError/status codes) — callers such as
 * the future LangGraph workflow decide how to handle a missing tool.
 */
export class GetToolByIdUseCase {
  public constructor(private readonly toolRegistryRepository: ToolRegistryRepository) {}

  public async execute(applicationId: string, toolId: string): Promise<Tool | null> {
    return this.toolRegistryRepository.getById(applicationId, toolId);
  }
}
