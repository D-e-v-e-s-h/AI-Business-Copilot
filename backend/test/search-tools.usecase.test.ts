import assert from "node:assert/strict";
import test from "node:test";

import { TOOL_SEARCH_TOP_K } from "../src/modules/ai/tools/domain/constants/tool-search.constants.js";
import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolVectorRanking, ToolVectorSearchPort } from "../src/modules/ai/tools/domain/ports/tool-vector-search.js";
import type {
  ToolMetadataFilter,
  ToolRegistryRepository
} from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import { SearchToolsUseCase } from "../src/modules/ai/tools/usecase/search-tools.usecase.js";

const tool = (toolId: string, toolName: string, description: string, keywords: string[], method = "GET"): Tool => ({
  toolId,
  toolName,
  description,
  endpoint: `/${toolId}`,
  method,
  parameters: [],
  keywords,
  applicationId: "app-1"
});

const lowStock = tool("tool-low", "getLowStockProducts", "Returns products below minimum stock", ["low", "stock"]);
const orders = tool("tool-orders", "listOrders", "Returns customer orders", ["orders"]);
const invoices = tool("tool-invoices", "listInvoices", "Returns invoices", ["invoices"], "PATCH");

const fakeRegistry = (
  tools: Tool[]
): ToolRegistryRepository & { calls: Array<{ applicationId: string; filter: ToolMetadataFilter }> } => {
  const registry = {
    calls: [] as Array<{ applicationId: string; filter: ToolMetadataFilter }>,
    registerTools: async () => undefined,
    listByApplication: async () => tools,
    getById: async () => null,
    search: async (applicationId: string, filter: ToolMetadataFilter) => {
      registry.calls.push({ applicationId, filter });

      return tools.filter((candidate) => !filter.method || candidate.method === filter.method.toUpperCase());
    },
    removeByApplication: async () => undefined
  };

  return registry;
};

const fakeVectorSearch = (
  result: ToolVectorRanking,
  onIndex?: (applicationId: string, tools: readonly Tool[]) => void
): ToolVectorSearchPort & { rankCalls: number; indexCalls: Array<{ applicationId: string; toolIds: string[] }> } => {
  const port = {
    rankCalls: 0,
    indexCalls: [] as Array<{ applicationId: string; toolIds: string[] }>,
    rank: async (): Promise<ToolVectorRanking> => {
      port.rankCalls += 1;

      return result;
    },
    index: async (applicationId: string, tools: readonly Tool[]) => {
      port.indexCalls.push({ applicationId, toolIds: tools.map((entry) => entry.toolId) });
      onIndex?.(applicationId, tools);
    }
  };

  return port;
};

const manyTools = (count: number): Tool[] =>
  Array.from({ length: count }, (_value, index) =>
    tool(`tool-${String(index).padStart(2, "0")}`, `listStockItems${index}`, "Returns stock items", ["stock"])
  );

test("a query with no filter still passes an exact metadata filter to the registry", async () => {
  const registry = fakeRegistry([lowStock, orders]);
  await new SearchToolsUseCase(registry).execute("app-1", { query: "low stock" });

  assert.deepEqual(registry.calls, [{ applicationId: "app-1", filter: {} }]);
});

test("the method filter reaches the registry and the query does not", async () => {
  const registry = fakeRegistry([lowStock, invoices]);
  await new SearchToolsUseCase(registry).execute("app-1", { query: "invoices", method: "PATCH" });

  assert.deepEqual(registry.calls, [{ applicationId: "app-1", filter: { method: "PATCH" } }]);
});

test("without a query it browses: every matching tool, unranked and uncapped", async () => {
  const tools = manyTools(TOOL_SEARCH_TOP_K + 5);
  const result = await new SearchToolsUseCase(fakeRegistry(tools)).execute("app-1", {});

  assert.deepEqual(result, tools);
});

test("ranks by keyword overlap when no vector search is wired", async () => {
  const registry = fakeRegistry([orders, lowStock, invoices]);
  const result = await new SearchToolsUseCase(registry).execute("app-1", { query: "which products are low on stock?" });

  assert.equal(result[0]?.toolId, "tool-low");
});

test("fuses the keyword and vector rankings rather than using either alone", async () => {
  const registry = fakeRegistry([orders, lowStock, invoices]);
  // Keyword ranking puts tool-low first; the vector half disagrees and puts
  // tool-orders first. tool-orders appears in both lists (2nd by keywords is
  // impossible here, so it wins only through the vector list) — the point is
  // that the fused order matches neither input list verbatim.
  const vectorSearch = fakeVectorSearch({ ranking: ["tool-orders", "tool-low", "tool-invoices"], missingVectors: false });

  const fused = (await new SearchToolsUseCase(registry, vectorSearch).execute("app-1", { query: "low stock" })).map(
    (entry) => entry.toolId
  );

  assert.equal(vectorSearch.rankCalls, 1);
  assert.deepEqual(fused, ["tool-low", "tool-orders", "tool-invoices"]);
  assert.notDeepEqual(fused, ["tool-orders", "tool-low", "tool-invoices"]);
});

test("caps the candidate list at K, which is the whole point of the milestone", async () => {
  const registry = fakeRegistry(manyTools(40));
  const result = await new SearchToolsUseCase(registry).execute("app-1", { query: "stock items" });

  assert.equal(result.length, TOOL_SEARCH_TOP_K);
});

test("an application with K tools or fewer is reordered but never narrowed", async () => {
  const tools = manyTools(TOOL_SEARCH_TOP_K);
  const result = await new SearchToolsUseCase(fakeRegistry(tools)).execute("app-1", { query: "stock" });

  assert.equal(result.length, TOOL_SEARCH_TOP_K);
  assert.deepEqual([...result].map((entry) => entry.toolId).sort(), tools.map((entry) => entry.toolId).sort());
});

/**
 * The one useful property of the pre-Milestone-24 fallback: OpenAI Tool
 * Selection must always have something to reason over. It is preserved, but
 * bounded by K instead of being the whole registry.
 */
test("a query matching nothing still returns candidates, bounded by K", async () => {
  const registry = fakeRegistry(manyTools(40));
  const result = await new SearchToolsUseCase(registry).execute("app-1", { query: "zzzz nonexistent" });

  assert.equal(result.length, TOOL_SEARCH_TOP_K);
});

test("an application with no tools returns nothing and asks the vector half for nothing", async () => {
  const vectorSearch = fakeVectorSearch({ ranking: null, missingVectors: true });

  assert.deepEqual(await new SearchToolsUseCase(fakeRegistry([]), vectorSearch).execute("app-1", { query: "x" }), []);
  assert.equal(vectorSearch.rankCalls, 0);
});

test("degrades to keyword-only when the vector half reports no ranking", async () => {
  const registry = fakeRegistry([orders, lowStock]);
  const vectorSearch = fakeVectorSearch({ ranking: null, missingVectors: false });

  const result = await new SearchToolsUseCase(registry, vectorSearch).execute("app-1", { query: "low stock" });

  assert.equal(result[0]?.toolId, "tool-low");
});

test("a vector half that rejects never fails the search", async () => {
  const registry = fakeRegistry([orders, lowStock]);
  const rejecting: ToolVectorSearchPort = {
    rank: async () => {
      throw new Error("should never escape");
    },
    index: async () => undefined
  };

  const result = await new SearchToolsUseCase(registry, rejecting).execute("app-1", { query: "low stock" });

  assert.equal(result[0]?.toolId, "tool-low");
});

test("schedules a backfill when vectors are missing, and does not wait for it", async () => {
  const registry = fakeRegistry([lowStock, orders]);
  let released: (() => void) | undefined;
  const blocked = new Promise<void>((resolve) => {
    released = resolve;
  });

  const vectorSearch: ToolVectorSearchPort & { indexed: string[] } = {
    indexed: [],
    rank: async () => ({ ranking: null, missingVectors: true }),
    index: async (applicationId) => {
      await blocked;
      vectorSearch.indexed.push(applicationId);
    }
  };

  const useCase = new SearchToolsUseCase(registry, vectorSearch);
  const result = await useCase.execute("app-1", { query: "low stock" });

  // The turn completed while the backfill is still blocked.
  assert.equal(result[0]?.toolId, "tool-low");
  assert.deepEqual(vectorSearch.indexed, []);

  released!();
  await useCase.whenBackfillsSettle();

  assert.deepEqual(vectorSearch.indexed, ["app-1"]);
});

test("the backfill receives the application's tools", async () => {
  const registry = fakeRegistry([lowStock, orders]);
  const vectorSearch = fakeVectorSearch({ ranking: null, missingVectors: true });
  const useCase = new SearchToolsUseCase(registry, vectorSearch);

  await useCase.execute("app-1", { query: "low stock" });
  await useCase.whenBackfillsSettle();

  assert.deepEqual(vectorSearch.indexCalls, [{ applicationId: "app-1", toolIds: ["tool-low", "tool-orders"] }]);
});

test("no backfill is scheduled when the vectors exist but ranking was merely unavailable", async () => {
  const vectorSearch = fakeVectorSearch({ ranking: null, missingVectors: false });
  const useCase = new SearchToolsUseCase(fakeRegistry([lowStock]), vectorSearch);

  await useCase.execute("app-1", { query: "low stock" });
  await useCase.whenBackfillsSettle();

  assert.deepEqual(vectorSearch.indexCalls, []);
});

test("no backfill is scheduled when the vector half already ranked", async () => {
  const vectorSearch = fakeVectorSearch({ ranking: ["tool-low"], missingVectors: false });
  const useCase = new SearchToolsUseCase(fakeRegistry([lowStock]), vectorSearch);

  await useCase.execute("app-1", { query: "low stock" });
  await useCase.whenBackfillsSettle();

  assert.deepEqual(vectorSearch.indexCalls, []);
});

test("concurrent searches in one application collapse into a single backfill", async () => {
  const registry = fakeRegistry([lowStock, orders]);
  let released: (() => void) | undefined;
  const blocked = new Promise<void>((resolve) => {
    released = resolve;
  });

  const vectorSearch = fakeVectorSearch({ ranking: null, missingVectors: true }, () => undefined);
  const originalIndex = vectorSearch.index.bind(vectorSearch);
  vectorSearch.index = async (applicationId, tools) => {
    await blocked;
    await originalIndex(applicationId, tools);
  };

  const useCase = new SearchToolsUseCase(registry, vectorSearch);

  await Promise.all([
    useCase.execute("app-1", { query: "low stock" }),
    useCase.execute("app-1", { query: "orders" }),
    useCase.execute("app-1", { query: "stock" })
  ]);

  released!();
  await useCase.whenBackfillsSettle();

  assert.equal(vectorSearch.indexCalls.length, 1);
});

test("different applications each get their own backfill", async () => {
  const vectorSearch = fakeVectorSearch({ ranking: null, missingVectors: true });
  const useCase = new SearchToolsUseCase(fakeRegistry([lowStock]), vectorSearch);

  await useCase.execute("app-1", { query: "low stock" });
  await useCase.whenBackfillsSettle();
  await useCase.execute("app-2", { query: "low stock" });
  await useCase.whenBackfillsSettle();

  assert.deepEqual(vectorSearch.indexCalls.map((call) => call.applicationId), ["app-1", "app-2"]);
});

test("a backfill that rejects never surfaces as an unhandled rejection or a failed turn", async () => {
  const rejecting: ToolVectorSearchPort = {
    rank: async () => ({ ranking: null, missingVectors: true }),
    index: async () => {
      throw new Error("should never escape");
    }
  };

  const useCase = new SearchToolsUseCase(fakeRegistry([lowStock]), rejecting);
  const result = await useCase.execute("app-1", { query: "low stock" });

  await useCase.whenBackfillsSettle();

  assert.equal(result[0]?.toolId, "tool-low");
});

test("a failed backfill is retried on a later turn rather than latching off", async () => {
  let attempts = 0;
  const flaky: ToolVectorSearchPort = {
    rank: async () => ({ ranking: null, missingVectors: true }),
    index: async () => {
      attempts += 1;

      throw new Error("still failing");
    }
  };

  const useCase = new SearchToolsUseCase(fakeRegistry([lowStock]), flaky);

  await useCase.execute("app-1", { query: "low stock" });
  await useCase.whenBackfillsSettle();
  await useCase.execute("app-1", { query: "low stock" });
  await useCase.whenBackfillsSettle();

  assert.equal(attempts, 2);
});
