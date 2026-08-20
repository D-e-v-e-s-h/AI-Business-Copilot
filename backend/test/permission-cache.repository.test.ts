import assert from "node:assert/strict";
import test from "node:test";

import type { PermissionRepository } from "../src/modules/ai-permissions/domain/repository/permission.repository.js";
import {
  CachedPermissionRepository,
  type PermissionCacheClient
} from "../src/infrastructure/redis/permission-cache.repository.js";

class FakeCacheClient implements PermissionCacheClient {
  public readonly store = new Map<string, string>();

  public getCalls: string[] = [];

  public setCalls: Array<{ key: string; value: string; ttlSeconds: number }> = [];

  public async get(key: string): Promise<string | null> {
    this.getCalls.push(key);
    return this.store.get(key) ?? null;
  }

  public async set(key: string, value: string, _mode: "EX", ttlSeconds: number): Promise<unknown> {
    this.setCalls.push({ key, value, ttlSeconds });
    this.store.set(key, value);
    return "OK";
  }
}

const fakeInner = (permissions: readonly string[]): PermissionRepository & { calls: number } => {
  const repository = {
    calls: 0,
    getPermissionsForRole: async () => {
      repository.calls += 1;
      return permissions;
    }
  };

  return repository;
};

test("cache miss falls through to the wrapped repository and populates the cache", async () => {
  const inner = fakeInner(["analytics:view"]);
  const cache = new FakeCacheClient();
  const repository = new CachedPermissionRepository(inner, cache, 300);

  const permissions = await repository.getPermissionsForRole("company-1", "Manager");

  assert.deepEqual(permissions, ["analytics:view"]);
  assert.equal(inner.calls, 1);
  assert.deepEqual(cache.setCalls, [
    { key: "permissions:company-1:Manager", value: JSON.stringify(["analytics:view"]), ttlSeconds: 300 }
  ]);
});

test("cache hit returns the cached value without calling the wrapped repository", async () => {
  const inner = fakeInner(["should-not-be-used"]);
  const cache = new FakeCacheClient();
  cache.store.set("permissions:company-1:Manager", JSON.stringify(["analytics:view", "chat:conversation:view"]));

  const repository = new CachedPermissionRepository(inner, cache, 300);
  const permissions = await repository.getPermissionsForRole("company-1", "Manager");

  assert.deepEqual(permissions, ["analytics:view", "chat:conversation:view"]);
  assert.equal(inner.calls, 0);
  assert.deepEqual(cache.setCalls, []);
});
