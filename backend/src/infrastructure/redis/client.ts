import { Redis } from "ioredis";

import { env } from "../../config/env.js";
import { logger, toErrorMessage } from "../../config/logger.js";
import { cacheConnectionOptions, queueConnectionOptions } from "../../config/redis.js";

/**
 * The process's two Redis connections — Milestone 36.
 *
 * One Redis *system*, as the frozen stack requires ("Redis: cache, BullMQ
 * infrastructure, generated tools, and tool registry"): same `REDIS_URL`, same
 * keyspace, same server. Two *connections*, because BullMQ and the request path
 * need opposite failure behaviour from the same server, and a single client
 * cannot provide both. See `config/redis.ts` for why.
 *
 * They are named rather than distinguished by a comment, and there is no
 * default export, so a new call site has to say which one it wants. Choosing
 * wrongly is exactly the defect this milestone closes.
 */

const withErrorLogging = (client: Redis, connectionName: string): Redis => {
  // ioredis emits `error` on a client with no listener as an unhandled event,
  // which `server.ts`'s Milestone 34 crash handler would take the process down
  // for. Each connection carries its own name so an outage on one is not read
  // as an outage on both.
  client.on("error", (error: Error) => {
    logger.error("Redis client error.", { connectionName, errorMessage: toErrorMessage(error) });
  });

  return client;
};

/**
 * BullMQ's connection. Unchanged: `maxRetriesPerRequest: null`, no command
 * timeout, retries forever.
 *
 * Used only by `infrastructure/queue/client.ts`, which BullMQ duplicates for
 * its own blocking operations.
 */
export const queueRedis = withErrorLogging(new Redis(env.REDIS_URL, queueConnectionOptions()), "queue");

/**
 * The request path's connection: permission cache and invalidator, rate-limit
 * counter, tool cache, tool registry, tool vectors, recipient throttle.
 *
 * Bounded, so a command this cannot deliver rejects and the caller's documented
 * fail-open policy actually runs.
 */
export const cacheRedis = withErrorLogging(new Redis(env.REDIS_URL, cacheConnectionOptions()), "cache");
