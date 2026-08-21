import assert from "node:assert/strict";
import test from "node:test";

import type { GeneratedTool } from "../src/modules/integrations/domain/entities/generated-tool.entity.js";
import { RedisToolCacheRepository, type ToolCacheRedisClient } from "../src/infrastructure/redis/tool-cache.repository.js";

class FakeRedisClient implements ToolCacheRedisClient {
  public readonly store = new Map<string, string>();

  public setCalls: Array<{ key: string; value: string }> = [];

  public async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  public async set(key: string, value: string): Promise<unknown> {
    this.setCalls.push({ key, value });
    this.store.set(key, value);
    return "OK";
  }
}

const sampleTools: GeneratedTool[] = [
  {
    toolId: "tool-1",
    toolName: "getLowStockProducts",
    description: "Returns all products below minimum stock",
    endpoint: "/products/low-stock",
    method: "GET",
    parameters: [],
    keywords: ["low", "stock", "products"],
    applicationId: "integration-1"
  }
];

test("storeTools() writes a JSON-serialized value under a tools:<integrationId> key", async () => {
  const client = new FakeRedisClient();
  const repository = new RedisToolCacheRepository(client);

  await repository.storeTools("integration-1", sampleTools);

  assert.deepEqual(client.setCalls, [{ key: "tools:integration-1", value: JSON.stringify(sampleTools) }]);
});

test("getTools() round-trips the tools stored by storeTools()", async () => {
  const client = new FakeRedisClient();
  const repository = new RedisToolCacheRepository(client);

  await repository.storeTools("integration-1", sampleTools);
  const result = await repository.getTools("integration-1");

  assert.deepEqual(result, sampleTools);
});

test("getTools() returns null when nothing has been cached for the integration", async () => {
  const client = new FakeRedisClient();
  const repository = new RedisToolCacheRepository(client);

  const result = await repository.getTools("missing-integration");

  assert.equal(result, null);
});

test("storeTools() for one integration does not affect another integration's cache", async () => {
  const client = new FakeRedisClient();
  const repository = new RedisToolCacheRepository(client);

  await repository.storeTools("integration-1", sampleTools);

  assert.equal(await repository.getTools("integration-2"), null);
});
