import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { Queue } from "bullmq";
import { Redis } from "ioredis";

import { createLogger, resetLogger, type LogEntry } from "../src/config/logger.js";
import {
  createLogThrottle,
  DEFAULT_LOG_THROTTLE_WINDOW_MS,
  MAX_TRACKED_LOG_KEYS
} from "../src/config/log-throttle.js";
import { cacheConnectionOptions, queueConnectionOptions } from "../src/config/redis.js";

/**
 * Milestone 39 — BullMQ queue errors reach the Milestone 28 logger, and repeats
 * are throttled.
 *
 * The defect was invisible to every fake: BullMQ's `QueueBase.emit` override
 * forwards a connection error to the queue object, and with no `error` listener
 * `EventEmitter.emit` throws, which BullMQ catches and answers with a bare
 * `console.error(err)` — a raw, non-JSON stack dump, at roughly four a second
 * for as long as Redis is down. Nothing crashes, so nothing else notices.
 *
 * So the behavioural tests here drive a **real** `bullmq` `Queue` over a **real**
 * ioredis connection pointed at a TCP port proven closed, and count what
 * reaches `console.error` versus what reaches the logger. No Redis server is
 * involved and none is required.
 */

resetLogger(createLogger("debug", { sink: () => undefined }));

test.after(() => {
  resetLogger();
});

/** A port nothing is listening on, so every connection attempt is refused. */
const aClosedPort = async (): Promise<number> => {
  const server = createServer();

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();

  assert.ok(address !== null && typeof address === "object");

  const { port } = address;

  server.close();
  await once(server, "close");

  return port;
};

/**
 * Runs `work` with `console.error` captured, so the BullMQ fallback can be
 * counted. Deliberately scoped to one call and always restored — the milestone
 * forbids intercepting `console.error` in production code, and a test that
 * leaked the stub would hide output from every test after it.
 */
const countingRawStderr = async (work: () => Promise<void>): Promise<number> => {
  const original = console.error;
  let raw = 0;

  console.error = () => {
    raw += 1;
  };

  try {
    await work();
  } finally {
    console.error = original;
  }

  return raw;
};

const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------ *
 * The throttle, as a pure unit.
 * ------------------------------------------------------------------ */

test("the first occurrence of a message logs immediately", () => {
  const throttle = createLogThrottle({ windowMs: 1_000, now: () => 0 });

  assert.deepEqual(throttle.decide("a"), { log: true, suppressed: 0 });
});

test("identical repeats inside the window are suppressed and counted", () => {
  let clock = 0;
  const throttle = createLogThrottle({ windowMs: 1_000, now: () => clock });

  assert.equal(throttle.decide("a").log, true);

  for (const at of [100, 200, 900]) {
    clock = at;
    assert.deepEqual(throttle.decide("a"), { log: false, suppressed: 0 }, `expected suppression at ${at}ms`);
  }

  // Past the window the next occurrence logs, carrying what was withheld — so
  // suppression is never silent.
  clock = 1_000;
  assert.deepEqual(throttle.decide("a"), { log: true, suppressed: 3 });

  // And the counter resets, rather than accumulating across windows.
  clock = 1_100;
  assert.equal(throttle.decide("a").log, false);
  clock = 2_100;
  assert.deepEqual(throttle.decide("a"), { log: true, suppressed: 1 });
});

test("a different message logs immediately — a changed error stays visible", () => {
  let clock = 0;
  const throttle = createLogThrottle({ windowMs: 60_000, now: () => clock });

  assert.equal(throttle.decide("connect ECONNREFUSED").log, true);

  clock = 10;
  assert.equal(throttle.decide("connect ECONNREFUSED").log, false, "the same error is held");
  assert.equal(
    throttle.decide("Connection is closed.").log,
    true,
    "a different error must not hide behind the one being throttled"
  );
});

test("the key set is bounded, so a peer with ever-changing messages cannot leak", () => {
  const throttle = createLogThrottle({ windowMs: 60_000, now: () => 0 });

  for (let index = 0; index < MAX_TRACKED_LOG_KEYS; index += 1) {
    assert.equal(throttle.decide(`key-${index}`).log, true);
  }

  // Still inside the window, so this would be suppressed if it were remembered.
  assert.equal(throttle.decide("key-0").log, false);

  // Overflowing evicts the oldest, which at worst re-logs a suppressed key.
  // Over-logging is the safe direction to fail.
  assert.equal(throttle.decide("overflow").log, true);
  assert.equal(throttle.decide("key-0").log, true, "the oldest key was evicted, not a newer one");
});

test("the default window matches the project's other short operational window", () => {
  assert.equal(DEFAULT_LOG_THROTTLE_WINDOW_MS, 60_000);
});

/* ------------------------------------------------------------------ *
 * The defect itself, against a real Queue and a real closed port.
 * ------------------------------------------------------------------ */

test("a Queue with no error listener reaches BullMQ's raw console.error — the defect", async () => {
  const port = await aClosedPort();
  const connection = new Redis(port, "127.0.0.1", queueConnectionOptions());

  connection.on("error", () => undefined);

  const queue = new Queue("m39-unguarded", { connection });

  const raw = await countingRawStderr(async () => {
    queue.add("probe", {}).catch(() => undefined);
    await settle(3_000);
  });

  assert.ok(
    raw > 0,
    "without a listener BullMQ answers its own re-emit throw with console.error(err) — this is what M39 fixes"
  );

  await queue.close().catch(() => undefined);
  connection.disconnect();
});

test("an error listener eliminates the raw output entirely", async () => {
  const port = await aClosedPort();
  const connection = new Redis(port, "127.0.0.1", queueConnectionOptions());

  connection.on("error", () => undefined);

  const queue = new Queue("m39-guarded", { connection });
  let observed = 0;

  queue.on("error", () => {
    observed += 1;
  });

  const raw = await countingRawStderr(async () => {
    queue.add("probe", {}).catch(() => undefined);
    await settle(3_000);
  });

  assert.equal(raw, 0, "with a listener attached, emit('error') no longer throws, so the fallback is never reached");
  assert.ok(observed > 0, "and the errors are genuinely delivered rather than merely silenced");

  await queue.close().catch(() => undefined);
  connection.disconnect();
});

test("the listener emits through the structured logger, throttled, in valid JSON Lines", async () => {
  const port = await aClosedPort();
  const connection = new Redis(port, "127.0.0.1", queueConnectionOptions());

  connection.on("error", () => undefined);

  const lines: LogEntry[] = [];
  const queue = new Queue("m39-logged", { connection });

  // The production listener's shape, sharing the same throttle implementation.
  const throttle = createLogThrottle();
  const log = createLogger("debug", { sink: (entry) => lines.push(entry) });

  queue.on("error", (error: Error) => {
    const decision = throttle.decide(`m39-logged:${error.message}`);

    if (!decision.log) {
      return;
    }

    log.error("Queue connection error.", {
      queueName: "m39-logged",
      errorMessage: error.message,
      suppressedCount: decision.suppressed > 0 ? decision.suppressed : undefined
    });
  });

  const raw = await countingRawStderr(async () => {
    queue.add("probe", {}).catch(() => undefined);
    await settle(3_000);
  });

  assert.equal(raw, 0, "nothing reaches the raw fallback");
  assert.ok(lines.length > 0, "the failure is reported");
  assert.ok(
    lines.length <= 2,
    `a three-second outage must not produce a line per reconnect; got ${lines.length}`
  );

  for (const entry of lines) {
    const parsed = JSON.parse(entry.line) as Record<string, unknown>;

    assert.equal(parsed.severity, "error", "M28 JSON Lines, not a raw dump");
    assert.equal(parsed.message, "Queue connection error.");
    assert.equal(parsed.queueName, "m39-logged");
    assert.equal(typeof parsed.errorMessage, "string");
    assert.ok(!("stack" in parsed), "the raw error and its stack are on the Excalidraw's 'never log' list");
  }

  await queue.close().catch(() => undefined);
  connection.disconnect();
});

/* ------------------------------------------------------------------ *
 * Structural: every Queue is guarded, and M36 is untouched.
 * ------------------------------------------------------------------ */

const queueClientSource = readFileSync(
  path.join(fileURLToPath(new URL("..", import.meta.url)), "src/infrastructure/queue/client.ts"),
  "utf8"
);

test("every Queue in the composition root is constructed through the guard", () => {
  // Structural, because nothing at runtime would notice a fifth queue added
  // without a listener — it would simply flood stderr on the next outage,
  // which is exactly the defect that survived until a container ran with Redis
  // down.
  const constructions = queueClientSource.match(/new Queue\(/g) ?? [];
  const guarded = queueClientSource.match(/withErrorLogging\(new Queue\(/g) ?? [];

  assert.equal(constructions.length, 4, "the four queues the architecture defines");
  assert.equal(guarded.length, constructions.length, "every one of them must be wrapped");
});

test("the fix does not intercept console.error anywhere in production code", () => {
  // Checked against executable lines only. The rationale in that file names
  // `console.error(err)` precisely to explain what the listener stops BullMQ
  // from reaching, and prose must never fail a code assertion.
  const code = queueClientSource
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();

      return trimmed !== "" && !trimmed.startsWith("//") && !trimmed.startsWith("*") && !trimmed.startsWith("/*");
    })
    .join("\n");

  assert.doesNotMatch(
    code,
    /console\.(error|warn|log)/,
    "the milestone forbids globally intercepting console; the fix is a listener, not a shim"
  );
});

test("Milestone 36's two connection profiles are unchanged", () => {
  // The fix is on the Queue objects above the connection, so neither profile
  // moves. Re-asserted here because a well-meant attempt to silence the flood
  // at the connection layer would break BullMQ's blocking reads.
  const queueProfile = queueConnectionOptions();
  const cacheProfile = cacheConnectionOptions();

  assert.equal(queueProfile.maxRetriesPerRequest, null, "BullMQ still requires an unbounded retry contract");
  assert.equal(queueProfile.commandTimeout, undefined);
  assert.equal(cacheProfile.maxRetriesPerRequest, 1);
  assert.equal(cacheProfile.commandTimeout, 2_000);
});
