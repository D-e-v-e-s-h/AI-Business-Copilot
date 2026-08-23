import assert from "node:assert/strict";
import test from "node:test";

import { MAX_REPORT_WORKER_CONCURRENCY, reportWorkerConcurrencySchema } from "../src/config/queue.js";

test("report worker concurrency defaults to 1 when unset", () => {
  assert.equal(reportWorkerConcurrencySchema.parse(undefined), 1);
});

test("accepts a configured value, coercing the string an environment variable provides", () => {
  assert.equal(reportWorkerConcurrencySchema.parse("4"), 4);
  assert.equal(reportWorkerConcurrencySchema.parse(1), 1);
  assert.equal(reportWorkerConcurrencySchema.parse(MAX_REPORT_WORKER_CONCURRENCY), MAX_REPORT_WORKER_CONCURRENCY);
});

test("rejects values that would disable or unbound the worker", () => {
  for (const value of [0, -1, MAX_REPORT_WORKER_CONCURRENCY + 1, 1000]) {
    assert.equal(
      reportWorkerConcurrencySchema.safeParse(value).success,
      false,
      `expected ${value} to be rejected`
    );
  }
});

test("rejects fractional and non-numeric values", () => {
  for (const value of [1.5, "two", "", "1.5", null, {}]) {
    assert.equal(
      reportWorkerConcurrencySchema.safeParse(value).success,
      false,
      `expected ${JSON.stringify(value)} to be rejected`
    );
  }
});

test("the upper bound keeps outbound concurrency controlled", () => {
  assert.ok(MAX_REPORT_WORKER_CONCURRENCY > 1);
  assert.ok(MAX_REPORT_WORKER_CONCURRENCY <= 20, "a report calls a customer API, OpenAI, and renders a PDF");
});
