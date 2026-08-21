import type { Tool } from "../domain/entities/tool.entity.js";
import type { ToolRegistryRepository } from "../domain/repository/tool-registry.repository.js";

export class ListToolsForApplicationUseCase {
  public constructor(private readonly toolRegistryRepository: ToolRegistryRepository) {}

  public async execute(applicationId: string): Promise<Tool[]> {
    return this.toolRegistryRepository.listByApplication(applicationId);
  }
}
