import assert from "node:assert/strict";
import test from "node:test";

import {
  CachedPermissionRepository,
  RedisPermissionCacheInvalidator
} from "../src/infrastructure/redis/permission-cache.repository.js";
import type { PermissionRepository } from "../src/modules/ai-permissions/domain/repository/permission.repository.js";

class FakeCache {
  public readonly store = new Map<string, string>();

  public readonly deleted: string[] = [];

  public async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  public async set(key: string, value: string): Promise<"OK"> {
    this.store.set(key, value);

    return "OK";
  }

  public async del(key: string): Promise<number> {
    this.deleted.push(key);

    return this.store.delete(key) ? 1 : 0;
  }
}

test("invalidate deletes exactly the key the cache-aside decorator writes", async () => {
  const cache = new FakeCache();
  let reads = 0;
  const inner: PermissionRepository = {
    getPermissionsForRole: async () => {
      reads += 1;

      return ["analytics:view"];
    }
  };
  const cached = new CachedPermissionRepository(inner, cache);

  await cached.getPermissionsForRole("company-1", "WarehouseSupervisor");
  await cached.getPermissionsForRole("company-1", "WarehouseSupervisor");

  assert.equal(reads, 1, "the second read must have been served from the cache");

  await new RedisPermissionCacheInvalidator(cache).invalidate("company-1", "WarehouseSupervisor");

  await cached.getPermissionsForRole("company-1", "WarehouseSupervisor");

  assert.equal(reads, 2, "after invalidation the next read must fall through to Firestore");
  assert.deepEqual(cache.deleted, ["permissions:company-1:WarehouseSupervisor"]);
});

test("invalidation is targeted: another company's and another role's entries survive", async () => {
  const cache = new FakeCache();

  cache.store.set("permissions:company-1:Manager", JSON.stringify(["analytics:view"]));
  cache.store.set("permissions:company-2:Manager", JSON.stringify(["analytics:view"]));
  cache.store.set("permissions:company-1:Auditor", JSON.stringify(["activity-log:view"]));

  await new RedisPermissionCacheInvalidator(cache).invalidate("company-1", "Manager");

  assert.equal(cache.store.has("permissions:company-1:Manager"), false);
  assert.equal(cache.store.has("permissions:company-2:Manager"), true);
  assert.equal(cache.store.has("permissions:company-1:Auditor"), true);
});

test("invalidating a key that was never cached is a no-op, not an error", async () => {
  const cache = new FakeCache();

  await new RedisPermissionCacheInvalidator(cache).invalidate("company-1", "NeverSeen");

  assert.deepEqual(cache.deleted, ["permissions:company-1:NeverSeen"]);
});

test("a Redis failure never rejects — the write it follows is already persisted", async () => {
  const errors: unknown[] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };

  try {
    const failing = {
      del: async () => {
        throw new Error("connection refused");
      }
    };

    await new RedisPermissionCacheInvalidator(failing).invalidate("company-1", "Manager");
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(errors.length, 1);
  // Log safety: identifiers and the error only, never cached permissions.
  assert.match(String((errors[0] as unknown[])[0]), /permissions:company-1:Manager/);
});
