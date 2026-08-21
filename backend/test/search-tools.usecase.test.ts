import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolRegistryRepository, ToolSearchFilter } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import { SearchToolsUseCase } from "../src/modules/ai/tools/usecase/search-tools.usecase.js";

const tool: Tool = {
  toolId: "tool-1",
  toolName: "getLowStockProducts",
  description: "Returns all products below minimum stock",
  endpoint: "/products/low-stock",
  method: "GET",
  parameters: [],
  keywords: ["low", "stock"],
  applicationId: "app-1"
};

const fakeRepository = (
  result: Tool[]
): ToolRegistryRepository & { calls: Array<{ applicationId: string; filter: ToolSearchFilter }> } => {
  const repository = {
    calls: [] as Array<{ applicationId: string; filter: ToolSearchFilter }>,
    registerTools: async () => undefined,
    listByApplication: async () => [],
    getById: async () => null,
    search: async (applicationId: string, filter: ToolSearchFilter) => {
      repository.calls.push({ applicationId, filter });
      return result;
    },
    removeByApplication: async () => undefined
  };

  return repository;
};

test("delegates the filter to the repository and returns its matches", async () => {
  const repository = fakeRepository([tool]);
  const useCase = new SearchToolsUseCase(repository);

  const result = await useCase.execute("app-1", { keyword: "stock" });

  assert.deepEqual(result, [tool]);
  assert.deepEqual(repository.calls, [{ applicationId: "app-1", filter: { keyword: "stock" } }]);
});

test("returns an empty array when nothing matches", async () => {
  const repository = fakeRepository([]);
  const useCase = new SearchToolsUseCase(repository);

  assert.deepEqual(await useCase.execute("app-1", { method: "DELETE" }), []);
});
