import { redis } from "../../../infrastructure/redis/client.js";
import { RedisToolRegistryRepository } from "../../../infrastructure/redis/tool-registry.repository.js";
import type { ToolRegistryRepository } from "./domain/repository/tool-registry.repository.js";
import { GetToolByIdUseCase } from "./usecase/get-tool-by-id.usecase.js";
import { ListToolsForApplicationUseCase } from "./usecase/list-tools-for-application.usecase.js";
import { RegisterToolsUseCase } from "./usecase/register-tools.usecase.js";
import { RemoveToolsForApplicationUseCase } from "./usecase/remove-tools-for-application.usecase.js";
import { SearchToolsUseCase } from "./usecase/search-tools.usecase.js";

let toolRegistryRepository: ToolRegistryRepository | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so consumers can defer importing this file until actually needed — keeping
 * Redis wiring out of code paths that inject fakes (tests always pass their own
 * repository instance).
 */
const getToolRegistryRepository = (): ToolRegistryRepository => {
  toolRegistryRepository ??= new RedisToolRegistryRepository(redis);

  return toolRegistryRepository;
};

export const getRegisterToolsUseCase = (): RegisterToolsUseCase => new RegisterToolsUseCase(getToolRegistryRepository());

export const getListToolsForApplicationUseCase = (): ListToolsForApplicationUseCase =>
  new ListToolsForApplicationUseCase(getToolRegistryRepository());

export const getGetToolByIdUseCase = (): GetToolByIdUseCase => new GetToolByIdUseCase(getToolRegistryRepository());

export const getSearchToolsUseCase = (): SearchToolsUseCase => new SearchToolsUseCase(getToolRegistryRepository());

export const getRemoveToolsForApplicationUseCase = (): RemoveToolsForApplicationUseCase =>
  new RemoveToolsForApplicationUseCase(getToolRegistryRepository());
