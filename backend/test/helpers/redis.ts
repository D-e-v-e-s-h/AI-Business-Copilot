import type { ToolRegistryRedisClient } from "../../src/infrastructure/redis/tool-registry.repository.js";

/**
 * In-memory stand-in for the ioredis client, satisfying the narrow structural
 * interface the Tool Registry repository declares. Milestone 9's tool cache
 * repository uses the same `tools:<applicationId>` key, so both can share one
 * instance — the integration tests rely on that to prove the registry the
 * workflow searches is the same store tool generation writes to.
 */
export class FakeRedis implements ToolRegistryRedisClient {
  private readonly store = new Map<string, string>();

  public readonly reads: string[] = [];

  public async get(key: string): Promise<string | null> {
    this.reads.push(key);

    return this.store.get(key) ?? null;
  }

  public async set(key: string, value: string): Promise<"OK"> {
    this.store.set(key, value);

    return "OK";
  }

  public async del(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }

  public keys(): string[] {
    return [...this.store.keys()];
  }
}
