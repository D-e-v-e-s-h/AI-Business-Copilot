import assert from "node:assert/strict";
import test from "node:test";

import { LangGraphAiWorkflow } from "../src/infrastructure/llm/langgraph-ai-workflow.js";
import { RedisToolCacheRepository } from "../src/infrastructure/redis/tool-cache.repository.js";
import { RedisToolRegistryRepository } from "../src/infrastructure/redis/tool-registry.repository.js";
import { RedisToolVectorRepository } from "../src/infrastructure/redis/tool-vector.repository.js";
import type { AiLanguageModel, ToolCandidateSummary } from "../src/modules/ai/graph/domain/ports/language-model.js";
import type { ToolExecutionPort } from "../src/modules/ai/graph/domain/ports/tool-execution.js";
import { TOOL_SEARCH_TOP_K } from "../src/modules/ai/tools/domain/constants/tool-search.constants.js";
import type { ToolEmbedder } from "../src/modules/ai/tools/domain/ports/tool-embedder.js";
import { SearchToolsUseCase } from "../src/modules/ai/tools/usecase/search-tools.usecase.js";
import { ToolVectorSearch } from "../src/modules/ai/tools/usecase/tool-vector-search.js";
import { parseOpenApiDocument } from "../src/modules/integrations/domain/services/openapi-document.service.js";
import { SwaggerToolPipeline } from "../src/modules/integrations/usecase/swagger-tool-pipeline.js";
import { silenceConsoleError } from "./helpers/console.js";
import { FakeRedis } from "./helpers/redis.js";

/**
 * Milestone 24 — Hybrid Tool Search end to end.
 *
 * Real Swagger tool pipeline → real Redis tool cache → real vector indexing →
 * real Redis vector store → real Tool Registry → real `SearchToolsUseCase` →
 * real `LangGraphAiWorkflow` (real `StateGraph`), over one shared in-memory
 * Redis. Only two things are faked, and for the same reasons every other
 * integration test in this suite fakes them: OpenAI cannot be called from a
 * test, and Redis is not available to it.
 *
 * The embedder is deterministic rather than random, so ranking assertions are
 * exact: each text becomes a vector over a fixed vocabulary, counting how often
 * each concept appears. That gives genuine similarity behaviour — a query about
 * stock really is closer to the low-stock tool than to the invoices tool —
 * without a network call.
 */
const VOCABULARY = ["stock", "order", "invoice", "customer", "product", "shipment"] as const;

const embedText = (text: string, dimensions: number): Float32Array => {
  const vector = new Float32Array(dimensions);
  const lowered = text.toLowerCase();

  VOCABULARY.forEach((term, index) => {
    if (index < dimensions) {
      vector[index] = (lowered.match(new RegExp(term, "g")) ?? []).length;
    }
  });

  // Keeps a text mentioning nothing in the vocabulary normalisable rather than
  // a zero vector, which would be dropped as unusable.
  vector[dimensions - 1] = (vector[dimensions - 1] ?? 0) + 0.01;

  return vector;
};

/**
 * `gate`, when supplied, blocks *indexing* calls only — an index embeds one
 * text per tool, a query embeds exactly one. That is what lets a test hold the
 * background backfill open while the foreground turn completes.
 */
const deterministicEmbedder = (gate?: Promise<void>): ToolEmbedder & { embedded: string[] } => {
  const embedded: string[] = [];

  return {
    embedded,
    model: "test-embedding-model",
    dimensions: VOCABULARY.length,
    embed: async (texts) => {
      if (gate && texts.length > 1) {
        await gate;
      }

      embedded.push(...texts);

      return texts.map((text) => embedText(text, VOCABULARY.length));
    }
  };
};

const failingEmbedder = (): ToolEmbedder => ({
  model: "test-embedding-model",
  dimensions: VOCABULARY.length,
  embed: async () => {
    throw new Error("embedding service unavailable");
  }
});

const swaggerDocument = (operations: Array<{ path: string; operationId: string; summary: string }>) =>
  parseOpenApiDocument({
    openapi: "3.0.0",
    paths: Object.fromEntries(
      operations.map(({ path, operationId, summary }) => [path, { get: { operationId, summary, parameters: [] } }])
    )
  });

const businessDocument = swaggerDocument([
  { path: "/products/low-stock", operationId: "getLowStockProducts", summary: "Returns products with low stock" },
  { path: "/orders", operationId: "listOrders", summary: "Returns customer orders" },
  { path: "/invoices", operationId: "listInvoices", summary: "Returns invoices" },
  { path: "/shipments", operationId: "listShipments", summary: "Returns shipment records" }
]);

const noopFetcher = { fetch: async () => ({ openapi: "3.0.0", paths: {} }) };

const buildStack = (options: { embedder?: ToolEmbedder } = {}) => {
  const redis = new FakeRedis();
  const embedder = options.embedder ?? deterministicEmbedder();

  const vectorRepository = new RedisToolVectorRepository(redis);
  const vectorSearch = new ToolVectorSearch(vectorRepository, embedder);

  // Real M9/M18 generation path, with the M24 indexer attached exactly as the
  // composition root attaches it.
  const pipeline = new SwaggerToolPipeline(noopFetcher, new RedisToolCacheRepository(redis), vectorSearch);

  // The registry the workflow actually searches, over the same Redis key the
  // pipeline just wrote.
  const registry = new RedisToolRegistryRepository(redis);
  const searchTools = new SearchToolsUseCase(registry, vectorSearch);

  return { redis, embedder, vectorRepository, vectorSearch, pipeline, registry, searchTools };
};

const recordingLanguageModel = (): AiLanguageModel & { candidateSets: ToolCandidateSummary[][] } => {
  const candidateSets: ToolCandidateSummary[][] = [];

  return {
    candidateSets,
    analyzeIntent: async () => "SINGLE_TOOL",
    selectTool: async ({ candidates }) => {
      candidateSets.push(candidates);

      return candidates[0]?.toolId ?? null;
    },
    extractParameters: async () => ({}),
    generateResponse: async () => "Here is what I found."
  };
};

const neverExecutes: ToolExecutionPort = {
  execute: async () => ({ success: true, data: [], message: "ok" })
};

test("generating tools writes both the tool set and its embeddings", async () => {
  const { pipeline, redis } = buildStack();

  await pipeline.generateAndStore(businessDocument, "app-1");

  assert.deepEqual(redis.keys().sort(), ["tool-vectors:app-1", "tools:app-1"]);
});

test("the embedding request carries tool metadata only — never endpoints, credentials or tokens", async () => {
  const { pipeline, embedder } = buildStack();
  const recording = embedder as ReturnType<typeof deterministicEmbedder>;

  await pipeline.generateAndStore(businessDocument, "app-1");

  const sent = recording.embedded.join("\n");

  assert.ok(sent.includes("getLowStockProducts"), "tool names are embedded");
  assert.equal(sent.includes("/products/low-stock"), false, "endpoints are not");
  assert.equal(sent.includes("Bearer"), false);
  assert.equal(sent.includes("app-1"), false);
});

test("a SINGLE_TOOL turn ranks the relevant tool first through the real graph", async () => {
  const { pipeline, searchTools } = buildStack();
  await pipeline.generateAndStore(businessDocument, "app-1");

  const languageModel = recordingLanguageModel();
  const workflow = new LangGraphAiWorkflow(languageModel, searchTools, neverExecutes);

  await workflow.run({
    userMessage: "Which products have low stock right now?",
    conversationId: "conv-1",
    companyId: "company-1",
    applicationId: "app-1",
    userId: "user-1",
    conversationContext: []
  });

  assert.equal(languageModel.candidateSets[0]?.[0]?.toolName, "getLowStockProducts");
});

/**
 * The cost this milestone exists to remove: before M24 the whole registry went
 * into the OpenAI Tool Selection prompt on every SINGLE_TOOL turn.
 */
test("a large application sends OpenAI Tool Selection at most K candidates, not the whole registry", async () => {
  const { pipeline, searchTools } = buildStack();
  const many = swaggerDocument(
    Array.from({ length: 60 }, (_value, index) => ({
      path: `/resource-${index}`,
      operationId: `listResource${index}`,
      summary: `Returns product and stock records for resource ${index}`
    }))
  );

  await pipeline.generateAndStore(many, "app-1");

  const languageModel = recordingLanguageModel();
  const workflow = new LangGraphAiWorkflow(languageModel, searchTools, neverExecutes);

  await workflow.run({
    userMessage: "Show me the stock records",
    conversationId: "conv-1",
    companyId: "company-1",
    applicationId: "app-1",
    userId: "user-1",
    conversationContext: []
  });

  assert.equal((await searchTools.execute("app-1", {})).length, 60, "the registry really does hold 60 tools");
  assert.equal(languageModel.candidateSets[0]?.length, TOOL_SEARCH_TOP_K);
});

test("tools and vectors never cross application boundaries", async () => {
  const { pipeline, searchTools, vectorRepository } = buildStack();

  await pipeline.generateAndStore(businessDocument, "app-1");
  await pipeline.generateAndStore(swaggerDocument([{ path: "/x", operationId: "listX", summary: "Returns x" }]), "app-2");

  const appOne = await searchTools.execute("app-1", { query: "low stock products" });
  const appTwo = await searchTools.execute("app-2", { query: "low stock products" });

  assert.ok(appOne.every((tool) => tool.applicationId === "app-1"));
  assert.deepEqual(appTwo.map((tool) => tool.toolName), ["listX"]);

  const appOneVectors = await vectorRepository.get("app-1");
  const appTwoVectors = await vectorRepository.get("app-2");

  assert.equal(appOneVectors!.vectors.size, 4);
  assert.equal(appTwoVectors!.vectors.size, 1);
  assert.equal([...appTwoVectors!.vectors.keys()].some((toolId) => appOneVectors!.vectors.has(toolId)), false);
});

test("regeneration re-embeds the new set and drops vectors for removed operations", async () => {
  const { pipeline, vectorRepository } = buildStack();

  const before = await pipeline.generateAndStore(businessDocument, "app-1");
  const removed = before.find((tool) => tool.toolName === "listInvoices")!;
  const survivor = before.find((tool) => tool.toolName === "getLowStockProducts")!;

  assert.ok((await vectorRepository.get("app-1"))!.vectors.has(removed.toolId));

  await pipeline.generateAndStore(
    swaggerDocument([
      { path: "/products/low-stock", operationId: "getLowStockProducts", summary: "Returns products with low stock" }
    ]),
    "app-1"
  );

  const after = await vectorRepository.get("app-1");

  assert.equal(after!.vectors.has(removed.toolId), false, "the deleted operation's vector is gone");
  // M18's deterministic tool ids are what let a surviving operation keep its
  // identity — and therefore its place in the vector set — across regeneration.
  assert.equal(after!.vectors.has(survivor.toolId), true);
  assert.equal(after!.vectors.size, 1);
});

/**
 * Decision 6: tools are the product, embeddings are an optimisation. A dead
 * embedding service must leave a fully usable application.
 */
test("tool generation survives an unavailable embedding service, and chat still answers", async () => {
  const restore = silenceConsoleError();

  try {
    const { pipeline, searchTools, redis } = buildStack({ embedder: failingEmbedder() });

    const tools = await pipeline.generateAndStore(businessDocument, "app-1");

    assert.equal(tools.length, 4);
    assert.deepEqual(redis.keys(), ["tools:app-1"], "tools stored, no vector key left behind");

    const languageModel = recordingLanguageModel();
    const workflow = new LangGraphAiWorkflow(languageModel, searchTools, neverExecutes);

    const result = await workflow.run({
      userMessage: "Which products have low stock?",
      conversationId: "conv-1",
      companyId: "company-1",
      applicationId: "app-1",
      userId: "user-1",
      conversationContext: []
    });

    assert.equal(result.finalResponse, "Here is what I found.");
    assert.equal(languageModel.candidateSets[0]?.[0]?.toolName, "getLowStockProducts", "keyword-only still ranks");
  } finally {
    restore();
  }
});

test("a tool set indexed before Milestone 24 is backfilled without delaying the turn that finds it missing", async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const { searchTools, vectorRepository, redis } = buildStack({ embedder: deterministicEmbedder(gate) });

  // Simulate a pre-M24 application: tools generated with no indexer at all.
  await new SwaggerToolPipeline(noopFetcher, new RedisToolCacheRepository(redis)).generateAndStore(
    businessDocument,
    "app-1"
  );

  assert.equal(await vectorRepository.get("app-1"), null);

  // The backfill's embedding call is held open for the whole of this turn, so
  // the turn completing at all is the proof that it never waited for it.
  const first = await searchTools.execute("app-1", { query: "low stock products" });

  assert.ok(first.length > 0, "the turn is served keyword-only rather than failing or waiting");
  assert.equal(first[0]?.toolName, "getLowStockProducts");
  assert.equal(await vectorRepository.get("app-1"), null, "nothing written while the backfill is still blocked");

  release!();
  await searchTools.whenBackfillsSettle();

  const backfilled = await vectorRepository.get("app-1");

  assert.equal(backfilled!.vectors.size, 4);
  assert.equal(backfilled!.model, "test-embedding-model");
});

test("the turn after a backfill ranks with vectors and asks for no further backfill", async () => {
  const { searchTools, vectorRepository, redis } = buildStack();

  await new SwaggerToolPipeline(noopFetcher, new RedisToolCacheRepository(redis)).generateAndStore(
    businessDocument,
    "app-1"
  );

  await searchTools.execute("app-1", { query: "low stock products" });
  await searchTools.whenBackfillsSettle();

  const before = await vectorRepository.get("app-1");
  const second = await searchTools.execute("app-1", { query: "low stock products" });
  await searchTools.whenBackfillsSettle();

  assert.equal(second[0]?.toolName, "getLowStockProducts");
  // Unchanged: a second backfill would have re-embedded and rewritten the set.
  assert.deepEqual([...(await vectorRepository.get("app-1"))!.vectors.keys()], [...before!.vectors.keys()]);
});

test("a stored set from a different embedding configuration is re-indexed rather than scored as noise", async () => {
  const { pipeline, redis, vectorRepository } = buildStack();
  await pipeline.generateAndStore(businessDocument, "app-1");

  // A configuration change: same tools, different model name.
  const otherEmbedder: ToolEmbedder = {
    model: "another-embedding-model",
    dimensions: VOCABULARY.length,
    embed: async (texts) => texts.map((text) => embedText(text, VOCABULARY.length))
  };
  const otherSearch = new SearchToolsUseCase(
    new RedisToolRegistryRepository(redis),
    new ToolVectorSearch(new RedisToolVectorRepository(redis), otherEmbedder)
  );

  await otherSearch.execute("app-1", { query: "low stock products" });
  await otherSearch.whenBackfillsSettle();

  assert.equal((await vectorRepository.get("app-1"))!.model, "another-embedding-model");
});

test("the hybrid outranks either half alone when they disagree", async () => {
  const { pipeline, searchTools, registry } = buildStack();
  await pipeline.generateAndStore(businessDocument, "app-1");

  // "customer order" hits listOrders on both halves (its summary is "Returns
  // customer orders"), so agreement puts it first — ahead of listInvoices,
  // which shares neither token.
  const ranked = await searchTools.execute("app-1", { query: "customer order history" });

  assert.equal(ranked[0]?.toolName, "listOrders");
  assert.equal((await registry.listByApplication("app-1")).length, 4, "nothing was removed from the registry");
});
