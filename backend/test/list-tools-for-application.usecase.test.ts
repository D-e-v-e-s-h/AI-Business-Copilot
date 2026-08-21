import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolRegistryRepository } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import { ListToolsForApplicationUseCase } from "../src/modules/ai/tools/usecase/list-tools-for-application.usecase.js";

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

const fakeRepository = (tools: Tool[]): ToolRegistryRepository & { listCalls: string[] } => {
  const repository = {
    listCalls: [] as string[],
    registerTools: async () => undefined,
    listByApplication: async (applicationId: string) => {
      repository.listCalls.push(applicationId);
      return tools;
    },
    getById: async () => null,
    search: async () => [],
    removeByApplication: async () => undefined
  };

  return repository;
};

test("returns the tools registered for the given application", async () => {
  const repository = fakeRepository([tool]);
  const useCase = new ListToolsForApplicationUseCase(repository);

  const result = await useCase.execute("app-1");

  assert.deepEqual(result, [tool]);
  assert.deepEqual(repository.listCalls, ["app-1"]);
});

test("returns an empty array when the application has no tools", async () => {
  const repository = fakeRepository([]);
  const useCase = new ListToolsForApplicationUseCase(repository);

  assert.deepEqual(await useCase.execute("app-1"), []);
});
