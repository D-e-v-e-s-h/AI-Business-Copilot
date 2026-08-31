import assert from "node:assert/strict";
import { once } from "node:events";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import express from "express";
import { Redis, type RedisOptions } from "ioredis";

import { createLogger, resetLogger, type LogEntry } from "../src/config/logger.js";
import {
  cacheConnectionOptions,
  queueConnectionOptions,
  redisRetryStrategy,
  REDIS_COMMAND_TIMEOUT_MS,
  REDIS_MAX_RECONNECT_DELAY_MS,
  REDIS_MAX_RETRIES_PER_REQUEST
} from "../src/config/redis.js";
import { CachedPermissionRepository } from "../src/infrastructure/redis/permission-cache.repository.js";
import { RedisFixedWindowRateLimitCounter } from "../src/infrastructure/redis/rate-limit.repository.js";
import type { PermissionRepository } from "../src/modules/ai-permissions/domain/repository/permission.repository.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { requestLogger } from "../src/shared/middleware/logger.middleware.js";
import { preAuthRateLimit } from "../src/shared/middleware/rateLimit.middleware.js";
import { request } from "./helpers/http.js";

/**
 * Milestone 36 — the Redis connection split.
 *
 * The defect this closes is invisible to a fake: an in-memory stand-in rejects
 * whenever a test tells it to, so every fail-open path already passed its unit
 * tests while the real client could never reach them. The only way to test it
 * is against a real ioredis client that genuinely cannot reach a server, so
 * that is what these tests use — the `http-tool-executor` convention of
 * standing in only the outer edge, applied to the one edge that was never
 * stood in.
 *
 * No Redis server is involved and none is required to run this file: the
 * clients are pointed at a TCP port that is provably closed.
 */

resetLogger(createLogger("debug", { sink: () => undefined }));

test.after(() => {
  resetLogger();
});

/**
 * A port nothing is listening on, obtained by binding one and releasing it, so
 * a connection to it is refused immediately and deterministically rather than
 * hanging on a firewall or reaching someone else's service.
 */
const aClosedPort = async (): Promise<number> => {
  const server: Server = createServer();

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();

  assert.ok(address !== null && typeof address === "object", "expected a bound TCP address");

  const { port } = address;

  server.close();
  await once(server, "close");

  return port;
};

/** A real ioredis client for a Redis that is not there. Always closed by the caller. */
const aClientForNothing = (port: number, options: RedisOptions): Redis => {
  const client = new Redis(port, "127.0.0.1", options);

  // An unhandled 'error' on an ioredis client would fail the test run rather
  // than the command, exactly as `withErrorLogging` prevents in production.
  client.on("error", () => undefined);

  return client;
};

const elapsedMs = async (work: () => Promise<unknown>): Promise<number> => {
  const startedAt = process.hrtime.bigint();

  await work();

  return Number(process.hrtime.bigint() - startedAt) / 1_000_000;
};

/* ------------------------------------------------------------------ *
 * The two profiles differ in exactly the way the defect requires.
 * ------------------------------------------------------------------ */

test("the queue profile keeps BullMQ's unbounded retry contract", () => {
  const options = queueConnectionOptions();

  assert.equal(options.maxRetriesPerRequest, null, "BullMQ requires maxRetriesPerRequest: null");
  assert.equal(options.commandTimeout, undefined, "a command timeout would cut BullMQ's blocking reads");
  assert.equal(options.lazyConnect, true);
  assert.equal(options.enableReadyCheck, true);
});

test("the cache profile bounds both ways a command can fail to settle", () => {
  const options = cacheConnectionOptions();

  assert.equal(
    options.maxRetriesPerRequest,
    REDIS_MAX_RETRIES_PER_REQUEST,
    "a finite retry bound is what flushes the offline queue when Redis is down"
  );
  assert.ok(
    typeof options.maxRetriesPerRequest === "number" && options.maxRetriesPerRequest > 0,
    "zero would flush on the first reconnect tick, rejecting commands during an ordinary blip"
  );
  assert.equal(
    options.commandTimeout,
    REDIS_COMMAND_TIMEOUT_MS,
    "the retry bound cannot see a socket that is open but unanswered; the command timeout can"
  );
});

test("the cache profile is otherwise identical to the queue profile, so healthy behaviour is unchanged", () => {
  const queue = queueConnectionOptions();
  const cache = cacheConnectionOptions();

  assert.equal(cache.lazyConnect, queue.lazyConnect);
  assert.equal(cache.enableReadyCheck, queue.enableReadyCheck);
  assert.equal(cache.retryStrategy, queue.retryStrategy);
  assert.equal(
    cache.enableOfflineQueue,
    undefined,
    "left at ioredis's default true: disabling it would reject the first command after a lazy connect"
  );
});

test("reconnection is never abandoned on either profile", () => {
  for (const attempt of [1, 2, 10, 1_000, 100_000]) {
    const delay = redisRetryStrategy(attempt);

    assert.equal(typeof delay, "number", "returning a non-number would stop ioredis reconnecting for good");
    assert.ok(
      delay > 0 && delay <= REDIS_MAX_RECONNECT_DELAY_MS,
      `unexpected backoff ${delay} for attempt ${attempt}`
    );
  }
});

/* ------------------------------------------------------------------ *
 * The defect itself, against a real client and a real closed port.
 * ------------------------------------------------------------------ */

test("a cache-profile command rejects promptly when Redis is unreachable", async () => {
  const port = await aClosedPort();
  const client = aClientForNothing(port, cacheConnectionOptions());

  try {
    const duration = await elapsedMs(async () => {
      await assert.rejects(
        async () => client.get("permissions:acme:ADMIN"),
        "a command that cannot be delivered must reject, not wait"
      );
    });

    assert.ok(
      duration < REDIS_COMMAND_TIMEOUT_MS,
      `expected the retry bound to reject before the ${REDIS_COMMAND_TIMEOUT_MS}ms backstop, took ${Math.round(duration)}ms`
    );
  } finally {
    client.disconnect();
  }
});

test("the same command on the queue profile does not settle — the defect, demonstrated", async () => {
  const port = await aClosedPort();
  const client = aClientForNothing(port, queueConnectionOptions());

  try {
    const outcome = await Promise.race([
      client
        .get("permissions:acme:ADMIN")
        .then(() => "settled")
        .catch(() => "settled"),
      new Promise<string>((resolve) => {
        setTimeout(() => resolve("pending"), REDIS_COMMAND_TIMEOUT_MS).unref();
      })
    ]);

    assert.equal(
      outcome,
      "pending",
      "maxRetriesPerRequest: null queues the command indefinitely — this is why the request path may not use this profile"
    );
  } finally {
    client.disconnect();
  }
});

/* ------------------------------------------------------------------ *
 * The split holds only while nothing on the request path reaches for
 * the queue connection, which a source scan is the only way to pin.
 * ------------------------------------------------------------------ */

const SOURCE_ROOT = fileURLToPath(new URL("../src", import.meta.url));

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);

    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith(".ts") ? [full] : [];
  });

/**
 * The connection a file gets is the whole of this milestone, and nothing at
 * runtime would notice a new call site importing the wrong one — it would
 * simply hang again during the next outage, which is precisely the defect that
 * survived every test until now. So the boundary is asserted structurally,
 * exactly as the composite-index file is pinned in both directions.
 */
test("queueRedis is imported only by the BullMQ composition root", () => {
  const importers = sourceFiles(SOURCE_ROOT)
    .filter((file) => /\bqueueRedis\b/.test(readFileSync(file, "utf8")))
    .map((file) => path.relative(SOURCE_ROOT, file).split(path.sep).join("/"))
    .sort();

  assert.deepEqual(
    importers,
    ["infrastructure/queue/client.ts", "infrastructure/redis/client.ts"],
    "anything on a request path must use cacheRedis; queueRedis never settles a command while Redis is down"
  );
});

/* ------------------------------------------------------------------ *
 * The fail-open policies, reached for real.
 * ------------------------------------------------------------------ */

test("the Milestone 29 rate-limit fail-open is reached with a real unreachable Redis", async () => {
  const port = await aClosedPort();
  const client = aClientForNothing(port, cacheConnectionOptions());
  const lines: LogEntry[] = [];

  const app = express();

  app.use(requestLogger());
  app.use(
    preAuthRateLimit({
      counter: new RedisFixedWindowRateLimitCounter(client),
      logger: createLogger("debug", { sink: (entry) => lines.push(entry) })
    })
  );
  app.get("/anything", (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} }));
  app.use(errorMiddleware);

  try {
    const response = await request(app, "/anything", { method: "GET" });

    assert.equal(response.status, 200, "a Redis outage must not deny API access (locked decision D4)");
    assert.equal(
      response.headers["ratelimit-limit"],
      undefined,
      "there is no count to report, and a fabricated one would be worse than none"
    );

    const warned = lines.find((entry) => entry.line.includes("Rate limit counter unavailable"));

    assert.ok(warned, "the fail-open branch must actually run, not merely exist");
    assert.equal(warned.level, "warn");
  } finally {
    client.disconnect();
  }
});

test("the Milestone 7 permission cache falls through to Firestore with a real unreachable Redis", async () => {
  const port = await aClosedPort();
  const client = aClientForNothing(port, cacheConnectionOptions());

  const reads: string[] = [];
  const inner: PermissionRepository = {
    getPermissionsForRole: async (companyId, role) => {
      reads.push(`${companyId}:${role}`);

      return ["analytics:view"];
    }
  };

  try {
    const duration = await elapsedMs(async () => {
      const permissions = await new CachedPermissionRepository(inner, client).getPermissionsForRole("acme", "ADMIN");

      assert.deepEqual(permissions, ["analytics:view"], "Redis is a cache, never the source of truth");
    });

    assert.deepEqual(reads, ["acme:ADMIN"], "the read must fall through to the wrapped repository exactly once");
    assert.ok(
      duration < REDIS_COMMAND_TIMEOUT_MS * 2,
      `the cache-aside read must not hang on an unreachable Redis, took ${Math.round(duration)}ms`
    );
  } finally {
    client.disconnect();
  }
});
