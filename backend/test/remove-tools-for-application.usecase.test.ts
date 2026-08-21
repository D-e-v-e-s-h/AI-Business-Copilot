import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolRegistryRepository } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import { RemoveToolsForApplicationUseCase } from "../src/modules/ai/tools/usecase/remove-tools-for-application.usecase.js";

const fakeRepository = (): ToolRegistryRepository & { removeCalls: string[] } => {
  const repository = {
    removeCalls: [] as string[],
    registerTools: async () => undefined,
    listByApplication: async () => [] as Tool[],
    getById: async () => null,
    search: async () => [],
    removeByApplication: async (applicationId: string) => {
      repository.removeCalls.push(applicationId);
    }
  };

  return repository;
};

test("delegates to the repository's removeByApplication with the given applicationId", async () => {
  const repository = fakeRepository();
  const useCase = new RemoveToolsForApplicationUseCase(repository);

  await useCase.execute("app-1");

  assert.deepEqual(repository.removeCalls, ["app-1"]);
});
