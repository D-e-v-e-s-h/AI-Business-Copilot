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

  /**
   * Opt-in read failure, off by default. Milestone 32 turns a *missing* tool
   * registry into a regeneration but must leave an *unreachable* Redis alone,
   * and the two are only distinguishable if a test can make a read reject
   * rather than answer `null`. Set it to the message ioredis would carry, run
   * the scenario, then set it back.
   */
  public failReads: string | null = null;

  public async get(key: string): Promise<string | null> {
    this.reads.push(key);

    if (this.failReads !== null) {
      throw new Error(this.failReads);
    }

    return this.store.get(key) ?? null;
  }

  /**
   * Milestone 25's recipient-observation throttle claims its window with
   * `SET key value EX ttl NX`, so this fake understands the conditional form as
   * well as the plain overwrite the Tool Registry uses. `NX` resolves to `null`
   * when the key already exists, exactly as ioredis does — that null is what the
   * throttle reads as "already recorded in this window".
   *
   * The TTL is accepted and ignored: no test in this suite depends on wall-clock
   * expiry, and simulating it would make throttle tests time-dependent. A test
   * that needs the window to have elapsed clears the key instead.
   */
  public async set(
    key: string,
    value: string,
    _mode?: "EX",
    _ttlSeconds?: number,
    condition?: "NX"
  ): Promise<"OK" | null> {
    if (condition === "NX" && this.store.has(key)) {
      return null;
    }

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
