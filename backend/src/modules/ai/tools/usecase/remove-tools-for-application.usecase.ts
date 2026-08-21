import type { ToolRegistryRepository } from "../domain/repository/tool-registry.repository.js";

/**
 * Removes an application's registered tool set — available to be invoked by
 * integration lifecycle events (e.g. a future integration deletion flow). Not
 * wired into any existing Milestone 8 use case automatically, since no such
 * cascade is defined by the architecture.
 */
export class RemoveToolsForApplicationUseCase {
  public constructor(private readonly toolRegistryRepository: ToolRegistryRepository) {}

  public async execute(applicationId: string): Promise<void> {
    await this.toolRegistryRepository.removeByApplication(applicationId);
  }
}
