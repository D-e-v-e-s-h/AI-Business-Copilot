import type { ToolRegistryRepository } from "../domain/repository/tool-registry.repository.js";
import type { ToolVectorRepository } from "../domain/repository/tool-vector.repository.js";

/**
 * Removes an application's registered tool set — available to be invoked by
 * integration lifecycle events (e.g. a future integration deletion flow). Not
 * wired into any existing Milestone 8 use case automatically, since no such
 * cascade is defined by the architecture.
 *
 * Milestone 24: the application's embeddings are removed with it. Leaving them
 * behind would let a later tool set inherit vectors describing operations that
 * no longer exist — for instance an application whose tools are cleared and
 * regenerated from a different Swagger document. The vector store must never
 * outlive the tool set it describes.
 */
export class RemoveToolsForApplicationUseCase {
  public constructor(
    private readonly toolRegistryRepository: ToolRegistryRepository,
    private readonly toolVectorRepository?: ToolVectorRepository
  ) {}

  public async execute(applicationId: string): Promise<void> {
    await this.toolRegistryRepository.removeByApplication(applicationId);
    await this.toolVectorRepository?.removeByApplication(applicationId);
  }
}
