import { z } from "zod";

/**
 * How many jobs one worker instance processes at a time.
 *
 * The default stays serial for every queue — background work reaches out to
 * customers' APIs, so raising it is a deliberate operational choice. The upper
 * bound is what keeps concurrency controlled: an operator cannot configure an
 * unbounded fan-out of outbound calls.
 *
 * Declared here rather than inline in `config/env.ts` so it can be validated in
 * tests without importing the environment module, which exits the process on
 * invalid configuration.
 */
const workerConcurrencySchema = (variableName: string, maximum: number) =>
  z.coerce
    .number()
    .int(`${variableName} must be a whole number`)
    .min(1, `${variableName} must be at least 1`)
    .max(maximum, `${variableName} must not exceed ${maximum}`)
    .default(1);

export const MAX_REPORT_WORKER_CONCURRENCY = 20;

/** A report calls a customer API, OpenAI, and renders charts and a PDF. */
export const reportWorkerConcurrencySchema = workerConcurrencySchema(
  "REPORT_WORKER_CONCURRENCY",
  MAX_REPORT_WORKER_CONCURRENCY
);

export const MAX_SWAGGER_SYNC_WORKER_CONCURRENCY = 20;

/**
 * A Swagger sync downloads and validates one customer's OpenAPI document and
 * rebuilds its tool set. It is lighter than a report, but every concurrent job
 * is still an outbound request to a different customer's infrastructure, so the
 * same bounded, opt-in shape applies.
 */
export const swaggerSyncWorkerConcurrencySchema = workerConcurrencySchema(
  "SWAGGER_SYNC_WORKER_CONCURRENCY",
  MAX_SWAGGER_SYNC_WORKER_CONCURRENCY
);
