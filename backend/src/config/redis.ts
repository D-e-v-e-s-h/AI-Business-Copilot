import type { RedisOptions } from "ioredis";

/**
 * Redis connection policy — Milestone 36.
 *
 * Until this milestone the process held **one** ioredis client, shared by
 * BullMQ and by every cache, counter and registry read on the request path, and
 * it was configured for BullMQ's requirements: `maxRetriesPerRequest: null`.
 *
 * That option disables the only mechanism ioredis has for giving up on a
 * pending command. Combined with `enableOfflineQueue` (true by default, and
 * required by `lazyConnect`), a command issued while Redis is unreachable is
 * never rejected — it sits in the offline queue and waits for a reconnection
 * that `retryStrategy` retries forever. So during a Redis outage:
 *
 *  - `RedisFixedWindowRateLimitCounter.hit()` never settles, so the Milestone 29
 *    fail-open in `rateLimit.middleware.ts` — a documented decision (D4), with
 *    its own `catch` and its own log line — was **unreachable**. Every request
 *    stalled in the pre-auth limiter instead of being allowed through.
 *  - `CachedPermissionRepository`'s cache-aside read never settles either, so
 *    the Milestone 7 fall-through to Firestore was unreachable for the same
 *    reason.
 *
 * Both policies were correct and tested; what was missing was a client that can
 * actually fail. This module supplies two connection profiles to the same Redis
 * server — the architecture's single Redis system is unchanged, and BullMQ
 * already opens duplicate connections of its own for blocking operations:
 *
 *  - `queueConnectionOptions()` — BullMQ's, deliberately **unchanged**.
 *  - `cacheConnectionOptions()` — everything on the request path, bounded.
 *
 * Nothing here is an environment variable. A timeout an operator can raise to
 * infinity is not a bound, which is the same rule Milestone 33's seven limits
 * follow; and these values are properties of "Redis is a cache, never the
 * source of truth", not of a deployment.
 */

/**
 * Reconnection backoff, shared by both profiles: 50 ms per attempt, capped at
 * two seconds.
 *
 * Always returns a number, so reconnection is never abandoned. That is
 * deliberate and is *not* what bounds a command — a client that stopped
 * reconnecting would stay down after a Redis restart, which is a far worse
 * failure than a slow one. What bounds a command is `maxRetriesPerRequest` and
 * `commandTimeout` below, both of which apply while this keeps retrying.
 */
export const REDIS_MAX_RECONNECT_DELAY_MS = 2_000;

export const redisRetryStrategy = (attempt: number): number =>
  Math.min(attempt * 50, REDIS_MAX_RECONNECT_DELAY_MS);

/**
 * How many reconnection attempts a queued command may sit through before
 * ioredis flushes it with `MaxRetriesPerRequestError`.
 *
 * One. `flushQueue` empties the offline queue as well as the command queue, so
 * this is what turns "waits forever" into "rejects", and with the backoff above
 * it lands after roughly 150 ms — fast enough that a Redis outage degrades a
 * request rather than hanging it.
 *
 * Not zero: ioredis treats the counter as `retryAttempts % (max + 1) === 0`, so
 * zero would flush on *every* reconnect tick including the first, rejecting
 * commands issued in the ordinary window where a connection is being
 * re-established after a blip. One tolerates that blip and still fails fast.
 */
export const REDIS_MAX_RETRIES_PER_REQUEST = 1;

/**
 * Hard per-command ceiling, started when the command is *issued* — before it is
 * written to a socket, and whether or not it ever is.
 *
 * The retry bound above covers a connection that is known to be down.
 * `commandTimeout` covers the case it cannot see: a socket that is open and
 * writable but whose peer has stopped answering (a dropped route, a hung
 * server, a container paused mid-flight), where no `close` event fires and no
 * reconnection is ever attempted, so nothing else would ever settle the
 * command.
 *
 * Two seconds. Every command this client issues is a single-key `GET`, `SET`,
 * `DEL`, `INCR` or `EXPIRE` against a cache — there are no blocking commands on
 * this connection, BullMQ's blocking reads being on the other profile — so two
 * seconds is orders of magnitude above a healthy round trip. It is set high
 * enough to also cover the first command after `lazyConnect`, which pays for
 * connection establishment and, on `rediss://`, a TLS handshake.
 */
export const REDIS_COMMAND_TIMEOUT_MS = 2_000;

/**
 * BullMQ's connection — unchanged from the single client this milestone split.
 *
 * `maxRetriesPerRequest: null` is BullMQ's own requirement and must stay: its
 * workers issue long-lived blocking reads that a retry bound or a command
 * timeout would cut, and a job whose command was flushed mid-flight is a job
 * whose lock has to expire. Queue work is not on a request path, has no user
 * waiting on it, and is already bounded by BullMQ's own `attempts`.
 */
export const queueConnectionOptions = (): RedisOptions => ({
  enableReadyCheck: true,
  lazyConnect: true,
  maxRetriesPerRequest: null,
  retryStrategy: redisRetryStrategy
});

/**
 * The connection every cache, counter and registry read on the request path
 * uses: the permission cache and its invalidator, the fixed-window rate-limit
 * counter, the tool cache, the tool registry, the tool vector store and the
 * recipient-observation throttle.
 *
 * Identical to the queue profile while Redis is healthy — same URL, same ready
 * check, same lazy connect, same backoff — and different only in that a command
 * it cannot deliver is eventually rejected instead of waiting forever. Every
 * caller above already has a documented policy for a rejected command; this is
 * what lets those policies run.
 *
 * `enableOfflineQueue` is left at its default `true` on purpose. Turning it off
 * would reject commands issued before the lazy connection is established —
 * including the very first command after startup, on a perfectly healthy Redis.
 */
export const cacheConnectionOptions = (): RedisOptions => ({
  enableReadyCheck: true,
  lazyConnect: true,
  maxRetriesPerRequest: REDIS_MAX_RETRIES_PER_REQUEST,
  commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
  retryStrategy: redisRetryStrategy
});
