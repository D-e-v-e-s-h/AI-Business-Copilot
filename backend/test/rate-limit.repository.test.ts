import assert from "node:assert/strict";
import test from "node:test";

import {
  RedisFixedWindowRateLimitCounter,
  resetRateLimitCounter,
  type RateLimitRedisClient
} from "../src/infrastructure/redis/rate-limit.repository.js";

/** Records every command, so ordering and re-arming are assertable. */
class FakeRateLimitRedis implements RateLimitRedisClient {
  private readonly counts = new Map<string, number>();

  public readonly commands: string[] = [];

  public incrFailsWith?: Error;

  public expireFailsWith?: Error;

  public async incr(key: string): Promise<number> {
    this.commands.push(`incr ${key}`);

    if (this.incrFailsWith) {
      throw this.incrFailsWith;
    }

    const next = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, next);

    return next;
  }

  public async expire(key: string, seconds: number): Promise<number> {
    this.commands.push(`expire ${key} ${seconds}`);

    if (this.expireFailsWith) {
      throw this.expireFailsWith;
    }

    return 1;
  }
}

test.after(() => {
  resetRateLimitCounter();
});

test("counts up within one window key", async () => {
  const redis = new FakeRateLimitRedis();
  const counter = new RedisFixedWindowRateLimitCounter(redis);

  assert.equal(await counter.hit("ratelimit:user:cmp-1:usr-1:0", 60), 1);
  assert.equal(await counter.hit("ratelimit:user:cmp-1:usr-1:0", 60), 2);
  assert.equal(await counter.hit("ratelimit:user:cmp-1:usr-1:0", 60), 3);
});

test("a different key is a different counter", async () => {
  const redis = new FakeRateLimitRedis();
  const counter = new RedisFixedWindowRateLimitCounter(redis);

  await counter.hit("ratelimit:user:cmp-1:usr-1:0", 60);
  await counter.hit("ratelimit:user:cmp-1:usr-1:0", 60);

  // The next window carries its own key, so the count restarts at 1 — the whole
  // mechanism behind the fixed window.
  assert.equal(await counter.hit("ratelimit:user:cmp-1:usr-1:60000", 60), 1);
  assert.equal(await counter.hit("ratelimit:user:cmp-2:usr-1:0", 60), 1);
});

test("the TTL is re-armed on every hit, not only the first", async () => {
  // If EXPIRE were issued only on the first hit and that one command failed, the
  // key would survive with no TTL and rate limit that identity forever. Re-arming
  // makes the failure self-healing on the very next request.
  const redis = new FakeRateLimitRedis();
  const counter = new RedisFixedWindowRateLimitCounter(redis);

  await counter.hit("k", 60);
  await counter.hit("k", 60);

  assert.deepEqual(redis.commands, ["incr k", "expire k 60", "incr k", "expire k 60"]);
});

test("INCR happens before EXPIRE, so a counted request is never uncounted", async () => {
  const redis = new FakeRateLimitRedis();
  const counter = new RedisFixedWindowRateLimitCounter(redis);

  await counter.hit("k", 60);

  assert.ok(redis.commands.indexOf("incr k") < redis.commands.indexOf("expire k 60"));
});

test("the window length is passed through to the TTL", async () => {
  const redis = new FakeRateLimitRedis();

  await new RedisFixedWindowRateLimitCounter(redis).hit("k", 60);

  assert.ok(redis.commands.includes("expire k 60"));
});

test("a Redis failure propagates rather than being swallowed here", async () => {
  // Fail-open is a decision about a *request*, so it lives in the middleware,
  // once. A counter that silently returned 0 would make that decision invisible
  // and untestable.
  const redis = new FakeRateLimitRedis();
  redis.incrFailsWith = new Error("READONLY You can't write against a read only replica.");

  await assert.rejects(() => new RedisFixedWindowRateLimitCounter(redis).hit("k", 60), /READONLY/);

  redis.incrFailsWith = undefined;
  redis.expireFailsWith = new Error("connection lost");

  await assert.rejects(() => new RedisFixedWindowRateLimitCounter(redis).hit("k", 60), /connection lost/);
});
