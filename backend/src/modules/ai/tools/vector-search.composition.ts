import { env } from "../../../config/env.js";
import { getOpenAiClient } from "../../../infrastructure/llm/openai-client.js";
import { OpenAiToolEmbedder } from "../../../infrastructure/llm/openai-tool-embedder.js";
import { cacheRedis } from "../../../infrastructure/redis/client.js";
import { RedisToolVectorRepository } from "../../../infrastructure/redis/tool-vector.repository.js";
import type { ToolEmbedder } from "./domain/ports/tool-embedder.js";
import type { ToolVectorSearchPort } from "./domain/ports/tool-vector-search.js";
import type { ToolVectorRepository } from "./domain/repository/tool-vector.repository.js";
import { ToolVectorSearch } from "./usecase/tool-vector-search.js";

/**
 * Milestone 24 — wiring for the vector half of Hybrid Tool Search, deliberately
 * in its own file rather than in `modules/ai/tools/index.ts`.
 *
 * Two composition roots need this one collaborator: `modules/ai/tools/index.ts`
 * (which ranks a chat turn with it) and `modules/integrations/index.ts` (whose
 * Swagger pipeline indexes a regenerated tool set with it). The tools root
 * already imports the integrations root for `GetIntegrationUseCase`, so having
 * the integrations root import the tools root back would close a cycle between
 * them. Extracting the shared piece keeps the dependency a tree and keeps the
 * instance single — which matters, because the model and dimension count
 * written into a stored vector set must be exactly the ones a query is later
 * embedded at.
 *
 * Lazily built, like every other composition root here, so importing this file
 * never constructs an OpenAI client or reads `OPENAI_API_KEY`.
 */
let toolVectorRepository: ToolVectorRepository | undefined;
let toolEmbedder: ToolEmbedder | undefined;
let toolVectorSearch: ToolVectorSearchPort | undefined;

export const getToolVectorRepository = (): ToolVectorRepository => {
  toolVectorRepository ??= new RedisToolVectorRepository(cacheRedis);

  return toolVectorRepository;
};

const getToolEmbedder = (): ToolEmbedder => {
  toolEmbedder ??= new OpenAiToolEmbedder(getOpenAiClient(), env.OPENAI_EMBEDDING_MODEL, env.OPENAI_EMBEDDING_DIMENSIONS);

  return toolEmbedder;
};

export const getToolVectorSearch = (): ToolVectorSearchPort => {
  toolVectorSearch ??= new ToolVectorSearch(getToolVectorRepository(), getToolEmbedder());

  return toolVectorSearch;
};
