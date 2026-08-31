import { HttpToolExecutor } from "../../../infrastructure/api-client/http-tool-executor.js";
import { cacheRedis } from "../../../infrastructure/redis/client.js";
import { RedisToolRegistryRepository } from "../../../infrastructure/redis/tool-registry.repository.js";
import { getGetIntegrationUseCase } from "../../integrations/index.js";
import type { ToolExecutorPort } from "./domain/ports/tool-executor.js";
import type { ToolRegistryRepository } from "./domain/repository/tool-registry.repository.js";
import { ExecuteToolUseCase } from "./usecase/execute-tool.usecase.js";
import { GetToolByIdUseCase } from "./usecase/get-tool-by-id.usecase.js";
import { ListToolsForApplicationUseCase } from "./usecase/list-tools-for-application.usecase.js";
import { RegisterToolsUseCase } from "./usecase/register-tools.usecase.js";
import { RemoveToolsForApplicationUseCase } from "./usecase/remove-tools-for-application.usecase.js";
import { SearchToolsUseCase } from "./usecase/search-tools.usecase.js";
import { getToolVectorRepository, getToolVectorSearch } from "./vector-search.composition.js";

let toolRegistryRepository: ToolRegistryRepository | undefined;
let searchToolsUseCase: SearchToolsUseCase | undefined;
let toolExecutor: ToolExecutorPort | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so consumers can defer importing this file until actually needed — keeping
 * Redis wiring out of code paths that inject fakes (tests always pass their own
 * repository instance).
 */
const getToolRegistryRepository = (): ToolRegistryRepository => {
  toolRegistryRepository ??= new RedisToolRegistryRepository(cacheRedis);

  return toolRegistryRepository;
};

export const getRegisterToolsUseCase = (): RegisterToolsUseCase => new RegisterToolsUseCase(getToolRegistryRepository());

export const getListToolsForApplicationUseCase = (): ListToolsForApplicationUseCase =>
  new ListToolsForApplicationUseCase(getToolRegistryRepository());

export const getGetToolByIdUseCase = (): GetToolByIdUseCase => new GetToolByIdUseCase(getToolRegistryRepository());

/**
 * Memoized, unlike the other use cases here, because this one holds state: the
 * in-flight lazy-backfill guard. A fresh instance per call would let concurrent
 * conversations in one application each start their own backfill.
 */
export const getSearchToolsUseCase = (): SearchToolsUseCase => {
  searchToolsUseCase ??= new SearchToolsUseCase(getToolRegistryRepository(), getToolVectorSearch());

  return searchToolsUseCase;
};

export const getRemoveToolsForApplicationUseCase = (): RemoveToolsForApplicationUseCase =>
  new RemoveToolsForApplicationUseCase(getToolRegistryRepository(), getToolVectorRepository());

const getToolExecutor = (): ToolExecutorPort => {
  toolExecutor ??= new HttpToolExecutor();

  return toolExecutor;
};

/**
 * Tool execution is internal (no REST route, no dedicated AI permission) and
 * deliberately exposed from this module rather than from `ai/graph`, so the
 * future Reports module can reuse it without depending on LangGraph.
 * `GetIntegrationUseCase` supplies the tenant-scoped Integration lookup.
 */
export const getExecuteToolUseCase = (): ExecuteToolUseCase =>
  new ExecuteToolUseCase(getToolRegistryRepository(), getGetIntegrationUseCase(), getToolExecutor());
