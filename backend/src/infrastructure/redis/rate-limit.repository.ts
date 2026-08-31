import { RATE_LIMIT_WINDOW_SECONDS, type RateLimitCounter } from "../../config/rate-limit.js";

/**
 * The narrow structural slice of ioredis this counter needs — the
 * `RecipientObservationRedisClient` convention, so a test substitutes a two-method
 * object rather than a Redis.
 */
export interface RateLimitRedisClient {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

/**
 * Redis-backed fixed-window counter (Milestone 29).
 *
 * `INCR` on a key that carries its own window start, so the window needs no
 * stored state: a new minute is a new key, and the old one falls away on its
 * TTL. `INCR` is atomic, so two instances counting the same identity at the same
 * moment cannot both read the same value and each believe it was under the
 * limit.
 *
 * **`EXPIRE` is issued on every hit, not only the first.** The obvious
 * optimisation — expire only when the count comes back as 1 — leaves one way to
 * fail permanently: if that single `EXPIRE` is the command that fails, the key
 * survives with no TTL and that identity is rate limited forever, with nothing to
 * clear it but a manual `DEL`. Re-arming on each hit costs one pipelined command
 * and makes the failure self-healing on the very next request. The re-arm cannot
 * extend a *live* window, because the window is identified by the key and not by
 * the TTL: at worst a spent key lingers unread for up to another 60 seconds.
 *
 * Failures are not caught here. What a counter failure means to a request is a
 * policy decision — fail-open — and it lives in `rateLimit.middleware.ts`, once,
 * where it can be tested once.
 */
export class RedisFixedWindowRateLimitCounter implements RateLimitCounter {
  public constructor(private readonly redisClient: RateLimitRedisClient) {}

  public async hit(key: string, windowSeconds: number = RATE_LIMIT_WINDOW_SECONDS): Promise<number> {
    const count = await this.redisClient.incr(key);

    await this.redisClient.expire(key, windowSeconds);

    return count;
  }
}

let counter: RateLimitCounter | undefined;

/**
 * Lazily built over the shared client, so importing a route file never opens a
 * Redis connection — the composition-root convention every module follows.
 */
export const getRateLimitCounter = async (): Promise<RateLimitCounter> => {
  counter ??= new RedisFixedWindowRateLimitCounter((await import("./client.js")).cacheRedis);

  return counter;
};

/** Test seam, matching `resetLogger`. */
export const resetRateLimitCounter = (replacement?: RateLimitCounter): void => {
  counter = replacement;
};
