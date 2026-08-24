import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_REPORT_WORKER_CONCURRENCY,
  MAX_SWAGGER_SYNC_WORKER_CONCURRENCY,
  reportWorkerConcurrencySchema,
  swaggerSyncWorkerConcurrencySchema
} from "../src/config/queue.js";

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

test("swagger sync worker concurrency defaults to 1 when unset", () => {
  assert.equal(swaggerSyncWorkerConcurrencySchema.parse(undefined), 1);
});

test("swagger sync worker concurrency accepts a configured value within its bounds", () => {
  assert.equal(swaggerSyncWorkerConcurrencySchema.parse("4"), 4);
  assert.equal(swaggerSyncWorkerConcurrencySchema.parse(1), 1);
  assert.equal(
    swaggerSyncWorkerConcurrencySchema.parse(MAX_SWAGGER_SYNC_WORKER_CONCURRENCY),
    MAX_SWAGGER_SYNC_WORKER_CONCURRENCY
  );
});

test("swagger sync worker concurrency rejects values that would disable or unbound the worker", () => {
  for (const value of [0, -1, MAX_SWAGGER_SYNC_WORKER_CONCURRENCY + 1, 1000, 1.5, "two", "", null, {}]) {
    assert.equal(
      swaggerSyncWorkerConcurrencySchema.safeParse(value).success,
      false,
      `expected ${JSON.stringify(value)} to be rejected`
    );
  }
});

test("the swagger sync upper bound keeps outbound Swagger fetching controlled", () => {
  assert.ok(MAX_SWAGGER_SYNC_WORKER_CONCURRENCY >= 1);
  assert.ok(
    MAX_SWAGGER_SYNC_WORKER_CONCURRENCY <= 20,
    "each concurrent sync is an outbound request to a different customer's infrastructure"
  );
});

test("each variable's validation messages name that variable, so a misconfiguration is actionable", () => {
  const reportError = reportWorkerConcurrencySchema.safeParse(0);
  const syncError = swaggerSyncWorkerConcurrencySchema.safeParse(0);

  assert.equal(reportError.success, false);
  assert.equal(syncError.success, false);
  assert.match(reportError.error!.issues[0]!.message, /REPORT_WORKER_CONCURRENCY/);
  assert.match(syncError.error!.issues[0]!.message, /SWAGGER_SYNC_WORKER_CONCURRENCY/);
});
