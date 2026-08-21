import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolRegistryRepository } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import { GetToolByIdUseCase } from "../src/modules/ai/tools/usecase/get-tool-by-id.usecase.js";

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

const fakeRepository = (found: Tool | null): ToolRegistryRepository & { calls: Array<{ applicationId: string; toolId: string }> } => {
  const repository = {
    calls: [] as Array<{ applicationId: string; toolId: string }>,
    registerTools: async () => undefined,
    listByApplication: async () => [],
    getById: async (applicationId: string, toolId: string) => {
      repository.calls.push({ applicationId, toolId });
      return found;
    },
    search: async () => [],
    removeByApplication: async () => undefined
  };

  return repository;
};

test("returns the tool when found within the given application", async () => {
  const repository = fakeRepository(tool);
  const useCase = new GetToolByIdUseCase(repository);

  const result = await useCase.execute("app-1", "tool-1");

  assert.deepEqual(result, tool);
  assert.deepEqual(repository.calls, [{ applicationId: "app-1", toolId: "tool-1" }]);
});

test("returns null (does not throw) when the tool is not found", async () => {
  const repository = fakeRepository(null);
  const useCase = new GetToolByIdUseCase(repository);

  const result = await useCase.execute("app-1", "missing-tool");

  assert.equal(result, null);
});
