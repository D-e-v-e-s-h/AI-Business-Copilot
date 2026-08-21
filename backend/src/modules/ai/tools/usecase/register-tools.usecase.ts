import type { Tool } from "../domain/entities/tool.entity.js";
import type { ToolRegistryRepository } from "../domain/repository/tool-registry.repository.js";

/**
 * Registers (or fully replaces) the tool set for an application. A whole-set
 * overwrite naturally satisfies both "register/store" and "replace/update" from
 * the Tool Registry requirements — there is no meaningful difference between
 * storing tools for the first time and regenerating them after a Swagger change.
 */
export class RegisterToolsUseCase {
  public constructor(private readonly toolRegistryRepository: ToolRegistryRepository) {}

  public async execute(applicationId: string, tools: readonly Tool[]): Promise<void> {
    await this.toolRegistryRepository.registerTools(applicationId, tools);
  }
}
