import { z } from "zod";

/**
 * How many report jobs one worker instance processes at a time.
 *
 * Defaults to 1 — a report is a heavy job (customer API calls, OpenAI, chart
 * and PDF rendering), so the safe default stays serial and raising it is a
 * deliberate operational choice. The upper bound is what keeps concurrency
 * controlled: an operator cannot configure an unbounded fan-out of outbound
 * calls to customers' APIs.
 *
 * Declared here rather than inline in `config/env.ts` so it can be validated in
 * tests without importing the environment module, which exits the process on
 * invalid configuration.
 */
export const MAX_REPORT_WORKER_CONCURRENCY = 20;

export const reportWorkerConcurrencySchema = z.coerce
  .number()
  .int("REPORT_WORKER_CONCURRENCY must be a whole number")
  .min(1, "REPORT_WORKER_CONCURRENCY must be at least 1")
  .max(MAX_REPORT_WORKER_CONCURRENCY, `REPORT_WORKER_CONCURRENCY must not exceed ${MAX_REPORT_WORKER_CONCURRENCY}`)
  .default(1);
