import { Queue, Worker, type Processor } from "bullmq";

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
  reportQueue ??= new Queue(REPORT_QUEUE_NAME, { connection });

  return reportQueue;
};

export const getReportSchedulerQueue = (): Queue => {
  schedulerQueue ??= new Queue(REPORT_SCHEDULER_QUEUE_NAME, { connection });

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
  swaggerSyncQueue ??= new Queue(SWAGGER_SYNC_QUEUE_NAME, { connection });

  return swaggerSyncQueue;
};

export const getSwaggerSyncSchedulerQueue = (): Queue => {
  swaggerSyncSchedulerQueue ??= new Queue(SWAGGER_SYNC_SCHEDULER_QUEUE_NAME, { connection });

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
