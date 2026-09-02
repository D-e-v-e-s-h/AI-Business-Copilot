import { Queue, Worker, type Processor } from "bullmq";

import { logger, toErrorMessage } from "../../config/logger.js";
import { createLogThrottle } from "../../config/log-throttle.js";
import { queueRedis } from "../redis/client.js";
import {
  REPORT_QUEUE_NAME,
  REPORT_SCHEDULER_QUEUE_NAME
} from "./report-queue.js";
import {
  SWAGGER_SYNC_QUEUE_NAME,
  SWAGGER_SYNC_SCHEDULER_QUEUE_NAME
} from "./swagger-sync-queue.js";

/**
 * BullMQ runs against the application's own Redis rather than a second Redis
 * system, as required by the frozen stack ("Redis: cache, BullMQ
 * infrastructure, generated tools, and tool registry").
 *
 * `queueRedis` is the connection configured for BullMQ's requirements —
 * `maxRetriesPerRequest: null`, no command timeout — and Milestone 36 left it
 * exactly as it was; BullMQ duplicates it itself for its blocking operations.
 * What changed is that everything on the *request* path moved off it and onto
 * `cacheRedis`, which is allowed to fail. This file is the only consumer of
 * `queueRedis`, and it must stay that way: see `config/redis.ts`.
 */
const connection = queueRedis;

/**
 * Milestone 39. Every `Queue` gets an `error` listener, and the listener is the
 * whole point rather than a formality.
 *
 * BullMQ's `QueueBase` overrides `emit`: it forwards the connection's errors to
 * the queue object, and when there is no `error` listener Node's `EventEmitter`
 * throws, which BullMQ catches and answers with a bare `console.error(err)`.
 * That is where the raw, non-JSON stack dumps came from during a Redis outage —
 * not from ioredis, which BullMQ always gives a listener of its own. The
 * process never crashed and Milestone 34's handler never fired, because that
 * `console.error` swallows the throw by design; what broke was Milestone 28's
 * "JSON Lines to stdout/stderr" rule, at roughly four lines a second, for as
 * long as Redis stayed down.
 *
 * A listener is all it takes: with one attached, `emit('error')` no longer
 * throws, so the fallback is never reached. It changes no BullMQ behaviour —
 * not retries, not workers, not scheduling, not shutdown — because an
 * `EventEmitter` listener is not a control-flow hook.
 *
 * The `Worker`s already had listeners (`jobs/report.job.ts`,
 * `jobs/swagger-sync.job.ts`) and keep them there; only the queues were
 * missing one. The gap mattered most exactly when it was hardest to see: both
 * job files `await upsertJobScheduler(...)` *before* constructing their
 * workers, so an outage at startup rejects there and leaves only the
 * listener-less queues running their reconnect loops.
 */
const throttle = createLogThrottle();

const withErrorLogging = <T extends Queue>(queue: T, queueName: string): T => {
  queue.on("error", (error: Error) => {
    const errorMessage = toErrorMessage(error);
    // Keyed by queue *and* message, so two queues failing differently are two
    // stories, and a changed error is never hidden behind an older one.
    const decision = throttle.decide(`${queueName}:${errorMessage}`);

    if (!decision.log) {
      return;
    }

    logger.error("Queue connection error.", {
      queueName,
      errorMessage,
      // Present only when repeats were withheld, so suppression is visible
      // rather than silent. `undefined` rather than a conditional spread: the
      // logger drops it, and the Milestone 17 log-safety rules require a log
      // context to be a flat object literal of identifiers.
      suppressedCount: decision.suppressed > 0 ? decision.suppressed : undefined
    });
  });

  return queue;
};

/** Test seam, matching `resetLogger` and `resetRateLimitCounter`. */
export const resetQueueErrorThrottle = (): void => throttle.reset();

let reportQueue: Queue | undefined;
let schedulerQueue: Queue | undefined;
let swaggerSyncQueue: Queue | undefined;
let swaggerSyncSchedulerQueue: Queue | undefined;

/**
 * Lazily constructed, like every other composition root here: importing this
 * module must not open a queue, so code paths that inject fakes never touch
 * Redis.
 */
export const getReportQueue = (): Queue => {
  reportQueue ??= withErrorLogging(new Queue(REPORT_QUEUE_NAME, { connection }), REPORT_QUEUE_NAME);

  return reportQueue;
};

export const getReportSchedulerQueue = (): Queue => {
  schedulerQueue ??= withErrorLogging(new Queue(REPORT_SCHEDULER_QUEUE_NAME, { connection }), REPORT_SCHEDULER_QUEUE_NAME);

  return schedulerQueue;
};

/**
 * `concurrency` is the validated `REPORT_WORKER_CONCURRENCY` setting (default
 * 1, hard-capped by config/queue.ts), so report throughput is operator-tunable
 * without ever becoming unbounded.
 */
export const createReportWorker = (processor: Processor, concurrency: number): Worker =>
  new Worker(REPORT_QUEUE_NAME, processor, { connection, concurrency });

/** The scan is a single cheap tick; it stays serial deliberately. */
export const createReportSchedulerWorker = (processor: Processor): Worker =>
  new Worker(REPORT_SCHEDULER_QUEUE_NAME, processor, { connection, concurrency: 1 });

export const getSwaggerSyncQueue = (): Queue => {
  swaggerSyncQueue ??= withErrorLogging(new Queue(SWAGGER_SYNC_QUEUE_NAME, { connection }), SWAGGER_SYNC_QUEUE_NAME);

  return swaggerSyncQueue;
};

export const getSwaggerSyncSchedulerQueue = (): Queue => {
  swaggerSyncSchedulerQueue ??= withErrorLogging(new Queue(SWAGGER_SYNC_SCHEDULER_QUEUE_NAME, { connection }), SWAGGER_SYNC_SCHEDULER_QUEUE_NAME);

  return swaggerSyncSchedulerQueue;
};

/**
 * `concurrency` is the validated `SWAGGER_SYNC_WORKER_CONCURRENCY` setting
 * (default 1, hard-capped by config/queue.ts), so an operator can tune how many
 * customers' Swagger documents are fetched at once without that fan-out ever
 * becoming unbounded.
 */
export const createSwaggerSyncWorker = (processor: Processor, concurrency: number): Worker =>
  new Worker(SWAGGER_SYNC_QUEUE_NAME, processor, { connection, concurrency });

/** The scan is a single cheap tick; it stays serial deliberately. */
export const createSwaggerSyncSchedulerWorker = (processor: Processor): Worker =>
  new Worker(SWAGGER_SYNC_SCHEDULER_QUEUE_NAME, processor, { connection, concurrency: 1 });

/**
 * Report and Swagger-sync queues are closed independently so that stopping one
 * background feature never tears down the other's queues.
 */
export const closeReportQueues = async (): Promise<void> => {
  await Promise.all([reportQueue?.close(), schedulerQueue?.close()]);

  reportQueue = undefined;
  schedulerQueue = undefined;
};

export const closeSwaggerSyncQueues = async (): Promise<void> => {
  await Promise.all([swaggerSyncQueue?.close(), swaggerSyncSchedulerQueue?.close()]);

  swaggerSyncQueue = undefined;
  swaggerSyncSchedulerQueue = undefined;
};
