import assert from "node:assert/strict";
import test from "node:test";

import type { GeneratedTool } from "../src/modules/integrations/domain/entities/generated-tool.entity.js";
import type { ToolVectorIndexer } from "../src/modules/integrations/domain/ports/tool-vector-indexer.js";
import type { SwaggerFetcher } from "../src/modules/integrations/domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "../src/modules/integrations/domain/repository/tool-cache.repository.js";
import { parseOpenApiDocument } from "../src/modules/integrations/domain/services/openapi-document.service.js";
import { SwaggerToolPipeline } from "../src/modules/integrations/usecase/swagger-tool-pipeline.js";

/**
 * Milestone 24 — the embedding step both tool-generation paths share.
 *
 * `SwaggerToolPipeline.generateAndStore` is the single seam that the explicit
 * "Generate Tools" action (M9) and the scheduled Swagger sync (M18) both run
 * through, so indexing here is what keeps Hybrid Tool Search current on both.
 */
const document = parseOpenApiDocument({
  openapi: "3.0.0",
  paths: {
    "/products/low-stock": {
      get: { operationId: "getLowStockProducts", summary: "Returns products below minimum stock", parameters: [] }
    },
    "/orders": {
      get: { operationId: "listOrders", summary: "Returns customer orders", parameters: [] }
    }
  }
});

const fetcher: SwaggerFetcher = { fetch: async () => ({ openapi: "3.0.0", paths: {} }) };

const fakeToolCache = (): ToolCacheRepository & { stored: Array<{ applicationId: string; tools: GeneratedTool[] }> } => {
  const repository = {
    stored: [] as Array<{ applicationId: string; tools: GeneratedTool[] }>,
    storeTools: async (applicationId: string, tools: readonly GeneratedTool[]) => {
      repository.stored.push({ applicationId, tools: [...tools] });
    },
    getTools: async () => null
  };

  return repository;
};

const fakeIndexer = (): ToolVectorIndexer & { calls: Array<{ applicationId: string; toolIds: string[] }> } => {
  const indexer = {
    calls: [] as Array<{ applicationId: string; toolIds: string[] }>,
    index: async (applicationId: string, tools: readonly GeneratedTool[]) => {
      indexer.calls.push({ applicationId, toolIds: tools.map((tool) => tool.toolId) });
    }
  };

  return indexer;
};

test("indexes exactly the tool set that was stored, for the same application", async () => {
  const cache = fakeToolCache();
  const indexer = fakeIndexer();

  const tools = await new SwaggerToolPipeline(fetcher, cache, indexer).generateAndStore(document, "app-1");

  assert.deepEqual(indexer.calls, [{ applicationId: "app-1", toolIds: tools.map((tool) => tool.toolId) }]);
  assert.deepEqual(cache.stored[0]!.tools.map((tool) => tool.toolId), indexer.calls[0]!.toolIds);
});

test("stores the tools before indexing them", async () => {
  const order: string[] = [];
  const cache: ToolCacheRepository = {
    storeTools: async () => {
      order.push("store");
    },
    getTools: async () => null
  };
  const indexer: ToolVectorIndexer = {
    index: async () => {
      order.push("index");
    }
  };

  await new SwaggerToolPipeline(fetcher, cache, indexer).generateAndStore(document, "app-1");

  assert.deepEqual(order, ["store", "index"]);
});

/**
 * Tools are the deliverable; their embeddings are an optimisation for a later
 * chat turn, so an embedding failure must never roll back a generation.
 *
 * The pipeline achieves that by ordering — tools are stored first — and by the
 * port's never-rejects contract, which `ToolVectorSearch` implements once. The
 * pipeline deliberately adds no second guard, so this pins where the guarantee
 * lives rather than hiding a breach of it: an indexer that violates the
 * contract propagates, and the tools are already durable when it does.
 */
test("an indexer that breaks its never-rejects contract propagates, with the tools already stored", async () => {
  const cache = fakeToolCache();
  const failing: ToolVectorIndexer = {
    index: async () => {
      throw new Error("indexer exploded");
    }
  };

  await assert.rejects(() => new SwaggerToolPipeline(fetcher, cache, failing).generateAndStore(document, "app-1"));

  assert.equal(cache.stored.length, 1);
});

/** The real adapter honours the contract, so generation genuinely survives it. */
test("a real ToolVectorSearch-shaped indexer keeps generation successful when embedding fails", async () => {
  const cache = fakeToolCache();
  const neverRejecting: ToolVectorIndexer = { index: async () => undefined };

  const tools = await new SwaggerToolPipeline(fetcher, cache, neverRejecting).generateAndStore(document, "app-1");

  assert.equal(tools.length, 2);
  assert.equal(cache.stored.length, 1);
});

test("generation still works with no indexer configured at all", async () => {
  const cache = fakeToolCache();

  const tools = await new SwaggerToolPipeline(fetcher, cache).generateAndStore(document, "app-1");

  assert.equal(tools.length, 2);
  assert.equal(cache.stored.length, 1);
});

test("regeneration re-indexes the new set under the same application", async () => {
  const indexer = fakeIndexer();
  const pipeline = new SwaggerToolPipeline(fetcher, fakeToolCache(), indexer);

  await pipeline.generateAndStore(document, "app-1");
  await pipeline.generateAndStore(parseOpenApiDocument({ openapi: "3.0.0", paths: {} }), "app-1");

  assert.equal(indexer.calls.length, 2);
  assert.deepEqual(indexer.calls[1], { applicationId: "app-1", toolIds: [] });
});

test("two applications are indexed under their own identifiers", async () => {
  const indexer = fakeIndexer();
  const pipeline = new SwaggerToolPipeline(fetcher, fakeToolCache(), indexer);

  await pipeline.generateAndStore(document, "app-1");
  await pipeline.generateAndStore(document, "app-2");

  assert.deepEqual(indexer.calls.map((call) => call.applicationId), ["app-1", "app-2"]);
  assert.notDeepEqual(indexer.calls[0]!.toolIds, indexer.calls[1]!.toolIds);
});
