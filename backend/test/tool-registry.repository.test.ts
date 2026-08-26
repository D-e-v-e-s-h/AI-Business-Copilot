import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import {
  RedisToolRegistryRepository,
  type ToolRegistryRedisClient
} from "../src/infrastructure/redis/tool-registry.repository.js";
import { RedisToolCacheRepository } from "../src/infrastructure/redis/tool-cache.repository.js";

class FakeRedisClient implements ToolRegistryRedisClient {
  public readonly store = new Map<string, string>();

  public async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  public async set(key: string, value: string): Promise<unknown> {
    this.store.set(key, value);
    return "OK";
  }

  public async del(key: string): Promise<unknown> {
    const existed = this.store.delete(key);
    return existed ? 1 : 0;
  }
}

const lowStockTool: Tool = {
  toolId: "tool-1",
  toolName: "getLowStockProducts",
  description: "Returns all products below minimum stock",
  endpoint: "/products/low-stock",
  method: "GET",
  parameters: [],
  keywords: ["low", "stock", "products"],
  applicationId: "app-1"
};

const updateProductTool: Tool = {
  toolId: "tool-2",
  toolName: "updateProduct",
  description: "Updates a product record",
  endpoint: "/products/{id}",
  method: "PATCH",
  parameters: [{ name: "id", in: "path", required: true, type: "string" }],
  keywords: ["update", "product"],
  applicationId: "app-1"
};

test("registerTools() then listByApplication() round-trips the full tool set", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());

  await repository.registerTools("app-1", [lowStockTool, updateProductTool]);
  const tools = await repository.listByApplication("app-1");

  assert.deepEqual(tools, [lowStockTool, updateProductTool]);
});

test("listByApplication() returns an empty array when nothing is registered", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());

  assert.deepEqual(await repository.listByApplication("app-1"), []);
});

test("registerTools() fully replaces the previous tool set (register/store and replace/update are the same operation)", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());

  await repository.registerTools("app-1", [lowStockTool, updateProductTool]);
  await repository.registerTools("app-1", [lowStockTool]);

  assert.deepEqual(await repository.listByApplication("app-1"), [lowStockTool]);
});

test("getById() finds a tool within the given application", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool, updateProductTool]);

  assert.deepEqual(await repository.getById("app-1", "tool-2"), updateProductTool);
});

test("getById() returns null when the tool does not exist", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool]);

  assert.equal(await repository.getById("app-1", "missing-tool"), null);
});

test("getById() does not find a tool registered under a different application (tenant isolation)", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool]);

  assert.equal(await repository.getById("app-2", "tool-1"), null);
});

test("search() filters by method", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool, updateProductTool]);

  assert.deepEqual(await repository.search("app-1", { method: "patch" }), [updateProductTool]);
});

test("search() matches the method case-insensitively", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool, updateProductTool]);

  assert.deepEqual(await repository.search("app-1", { method: "GET" }), [lowStockTool]);
  assert.deepEqual(await repository.search("app-1", { method: "PaTcH" }), [updateProductTool]);
});

/**
 * Milestone 24 moved relevance ranking out of the repository and into
 * `SearchToolsUseCase`: ranking needs an embedding model and a vector set,
 * which a storage adapter has no business knowing about. What is left here is
 * exact metadata matching, and the repository must not silently act on a
 * ranking field that reaches it by accident.
 */
test("search() ignores anything that is not an exact metadata filter", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool, updateProductTool]);

  assert.deepEqual(
    await repository.search("app-1", { query: "how much stock is left?" } as { method?: string }),
    [lowStockTool, updateProductTool]
  );
});

test("search() with no filter returns every registered tool", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool, updateProductTool]);

  assert.deepEqual(await repository.search("app-1", {}), [lowStockTool, updateProductTool]);
});

test("removeByApplication() clears the registered tools for that application only", async () => {
  const repository = new RedisToolRegistryRepository(new FakeRedisClient());
  await repository.registerTools("app-1", [lowStockTool]);
  await repository.registerTools("app-2", [updateProductTool]);

  await repository.removeByApplication("app-1");

  assert.deepEqual(await repository.listByApplication("app-1"), []);
  assert.deepEqual(await repository.listByApplication("app-2"), [updateProductTool]);
});

test("uses the exact same Redis key convention as Milestone 9's RedisToolCacheRepository (no second storage system)", async () => {
  const client = new FakeRedisClient();
  const toolCache = new RedisToolCacheRepository(client);
  const toolRegistry = new RedisToolRegistryRepository(client);

  // Written via Milestone 9's generate-tools storage path...
  await toolCache.storeTools("app-1", [lowStockTool]);

  // ...is immediately visible via the Tool Registry, reading the same Redis data.
  assert.deepEqual(await toolRegistry.listByApplication("app-1"), [lowStockTool]);
  assert.deepEqual(await toolRegistry.getById("app-1", "tool-1"), lowStockTool);
});
