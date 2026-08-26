import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolRegistryRepository } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import type { ToolVectorRepository } from "../src/modules/ai/tools/domain/repository/tool-vector.repository.js";
import { RemoveToolsForApplicationUseCase } from "../src/modules/ai/tools/usecase/remove-tools-for-application.usecase.js";

const fakeVectorRepository = (): ToolVectorRepository & { removeCalls: string[] } => {
  const repository = {
    removeCalls: [] as string[],
    get: async () => null,
    save: async () => undefined,
    removeByApplication: async (applicationId: string) => {
      repository.removeCalls.push(applicationId);
    }
  };

  return repository;
};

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

/**
 * Milestone 24 decision 8: the vector store must never outlive the tool set it
 * describes, or a later tool set could inherit vectors for operations that no
 * longer exist.
 */
test("removes the application's embeddings along with its tools", async () => {
  const registry = fakeRepository();
  const vectors = fakeVectorRepository();

  await new RemoveToolsForApplicationUseCase(registry, vectors).execute("app-1");

  assert.deepEqual(registry.removeCalls, ["app-1"]);
  assert.deepEqual(vectors.removeCalls, ["app-1"]);
});

test("removes only the given application's embeddings", async () => {
  const vectors = fakeVectorRepository();
  const useCase = new RemoveToolsForApplicationUseCase(fakeRepository(), vectors);

  await useCase.execute("app-1");
  await useCase.execute("app-2");

  assert.deepEqual(vectors.removeCalls, ["app-1", "app-2"]);
});
