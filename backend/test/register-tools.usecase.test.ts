import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolRegistryRepository, ToolSearchFilter } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import { RegisterToolsUseCase } from "../src/modules/ai/tools/usecase/register-tools.usecase.js";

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

const fakeRepository = (): ToolRegistryRepository & { registerCalls: Array<{ applicationId: string; tools: Tool[] }> } => {
  const repository = {
    registerCalls: [] as Array<{ applicationId: string; tools: Tool[] }>,
    registerTools: async (applicationId: string, tools: readonly Tool[]) => {
      repository.registerCalls.push({ applicationId, tools: [...tools] });
    },
    listByApplication: async () => [],
    getById: async () => null,
    search: async (_applicationId: string, _filter: ToolSearchFilter) => [],
    removeByApplication: async () => undefined
  };

  return repository;
};

test("delegates to the repository's registerTools with the given applicationId and tools", async () => {
  const repository = fakeRepository();
  const useCase = new RegisterToolsUseCase(repository);

  await useCase.execute("app-1", [tool]);

  assert.deepEqual(repository.registerCalls, [{ applicationId: "app-1", tools: [tool] }]);
});

test("supports registering an empty tool set", async () => {
  const repository = fakeRepository();
  const useCase = new RegisterToolsUseCase(repository);

  await useCase.execute("app-1", []);

  assert.deepEqual(repository.registerCalls, [{ applicationId: "app-1", tools: [] }]);
});
