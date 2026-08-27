import assert from "node:assert/strict";
import test from "node:test";

import express from "express";

import { createLogger, resetLogger, type LogEntry, type LogSink } from "../src/config/logger.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { ERROR_CODES } from "../src/shared/errors/error-codes.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { requestLogger } from "../src/shared/middleware/logger.middleware.js";
import { request } from "./helpers/http.js";

/**
 * Milestone 28 — what `error.middleware.ts` *logs*.
 *
 * Architecture_Design.excalidraw "📘 Operational Logging":
 *   "Unexpected 500 errors: Log error name, message and stack with request
 *    context." / "401 / 403: Logged at warn level."
 *
 * Before this milestone the 500 branch was `console.error("Unexpected
 * application error.")` with the error itself never passed — so every
 * unexpected failure recorded that one had happened and nothing about where or
 * why. The response envelopes are frozen Chapter 9 contract and must come
 * through this change byte-identical; the tests below assert both halves.
 */

type Entry = Record<string, unknown>;

const collector = () => {
  const entries: LogEntry[] = [];
  const sink: LogSink = (entry) => entries.push(entry);

  return {
    sink,
    get lines(): Entry[] {
      return entries.map((entry) => JSON.parse(entry.line) as Entry);
    },
    get raw(): LogEntry[] {
      return entries;
    },
    of(severity: string): Entry[] {
      return this.lines.filter((line) => line.severity === severity);
    }
  };
};

/** `app.ts`'s chain, with one route that throws whatever a test hands it. */
const buildApp = (sink: LogSink, thrown: unknown, withRequestLogger = true): express.Express => {
  const app = express();

  resetLogger(createLogger("debug", { sink }));

  if (withRequestLogger) {
    app.use(requestLogger({ logger: createLogger("debug", { sink }) }));
  }

  app.use(express.json({ limit: "1mb" }));

  const router = express.Router();
  router.post("/:reportId", () => {
    throw thrown;
  });
  app.use("/api/reports", router);

  app.use((_request, _response, next) => {
    next(new AppError("Route not found.", 404, ERROR_CODES.NOT_FOUND));
  });
  app.use(errorMiddleware);

  return app;
};

test.after(() => {
  resetLogger();
});

/* ------------------------------------------------------------ unexpected 500 */

test("an unexpected error logs name, message and stack with request context, at error", async () => {
  const log = collector();
  const app = buildApp(log.sink, new TypeError("cannot read properties of undefined"));

  const response = await request(app, "/api/reports/rep-1", { body: {} });

  assert.equal(response.status, 500);

  const errors = log.of("error");
  assert.equal(errors.length, 1);

  const [line] = errors;
  assert.equal(line!.message, "Unexpected application error.");
  assert.equal(line!.errorName, "TypeError");
  assert.equal(line!.errorMessage, "cannot read properties of undefined");
  assert.equal(typeof line!.errorStack, "string");
  assert.match(line!.errorStack as string, /TypeError: cannot read properties of undefined/);

  // Request context, so the line resolves to the request that produced it.
  assert.equal(line!.method, "POST");
  assert.equal(line!.route, "/api/reports/:reportId");
  assert.equal(line!.status, 500);
  assert.equal(typeof line!.requestId, "string");
});

test("the error line goes to stderr", async () => {
  const log = collector();
  const app = buildApp(log.sink, new Error("boom"));

  await request(app, "/api/reports/rep-1", { body: {} });

  const errorEntry = log.raw.find((entry) => entry.level === "error");
  assert.equal(errorEntry?.stream, "stderr");
});

test("the error line shares its requestId with the completion line and the response header", async () => {
  const log = collector();
  const app = buildApp(log.sink, new Error("boom"));

  const response = await request(app, "/api/reports/rep-1", { body: {} });

  const requestId = response.headers["x-request-id"];
  assert.ok(requestId);
  assert.equal(log.of("error")[0]!.requestId, requestId);
  assert.equal(log.of("info")[0]!.requestId, requestId);
});

test("a thrown non-Error still logs a usable name and message, and no stack", async () => {
  const log = collector();
  const app = buildApp(log.sink, "just a string");

  const response = await request(app, "/api/reports/rep-1", { body: {} });

  assert.equal(response.status, 500);

  const [line] = log.of("error");
  assert.equal(line!.errorName, "string");
  assert.equal(line!.errorMessage, "just a string");
  assert.equal("errorStack" in line!, false, "an absent stack is dropped, not logged as null");
});

test("the raw error object never reaches the log — only name, message and stack", async () => {
  const log = collector();
  const failure = Object.assign(new Error("boom"), {
    // The kind of thing an SDK error carries, and exactly what the Excalidraw's
    // "Never log: raw error objects" rule exists to keep out.
    response: { body: { customerRevenue: 52_000 } },
    config: { headers: { authorization: "Bearer super-secret-token" } },
    deliveryDestination: "+919876543210"
  });
  const app = buildApp(log.sink, failure);

  await request(app, "/api/reports/rep-1", { body: {} });

  const serialized = JSON.stringify(log.lines);
  for (const leaked of ["customerRevenue", "52000", "super-secret-token", "919876543210", "authorization"]) {
    assert.equal(serialized.includes(leaked), false, `${leaked} must not reach the log`);
  }
});

test("the 500 response envelope is unchanged by the logging", async () => {
  const log = collector();
  const app = buildApp(log.sink, new Error("internal detail nobody should see"));

  const response = await request(app, "/api/reports/rep-1", { body: {} });

  assert.equal(response.status, 500);
  assert.deepEqual(response.json, {
    success: false,
    message: "An unexpected error occurred.",
    error: { code: "INTERNAL_SERVER_ERROR" }
  });
  assert.equal(response.body.includes("internal detail nobody should see"), false);
});

/* ------------------------------------------------------------------ 401/403 */

for (const [status, code] of [
  [401, ERROR_CODES.UNAUTHORIZED],
  [403, ERROR_CODES.FORBIDDEN]
] as const) {
  test(`a ${status} is logged at warn with its code and request context`, async () => {
    const log = collector();
    const app = buildApp(log.sink, new AppError("Nope", status, code));

    const response = await request(app, "/api/reports/rep-1", { body: {} });

    assert.equal(response.status, status);

    const warnings = log.of("warn");
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]!.message, "Request rejected.");
    assert.equal(warnings[0]!.status, status);
    assert.equal(warnings[0]!.code, code);
    assert.equal(warnings[0]!.route, "/api/reports/:reportId");
    assert.equal(log.of("error").length, 0, "an operational rejection is not an error");
  });
}

test("the warn line goes to stderr and carries no stack", async () => {
  const log = collector();
  const app = buildApp(log.sink, new AppError("Unauthorized", 401, ERROR_CODES.UNAUTHORIZED));

  await request(app, "/api/reports/rep-1", { body: {} });

  const warnEntry = log.raw.find((entry) => entry.level === "warn");
  assert.equal(warnEntry?.stream, "stderr");
  assert.equal("errorStack" in log.of("warn")[0]!, false);
});

/* --------------------------------------------- the other operational statuses */

test("400, 404 and 409 add no line of their own — the completion log already records them", async () => {
  for (const [status, code] of [
    [400, ERROR_CODES.VALIDATION_ERROR],
    [404, ERROR_CODES.NOT_FOUND],
    [409, ERROR_CODES.CONFLICT]
  ] as const) {
    const log = collector();
    const app = buildApp(log.sink, new AppError("Nope", status, code));

    const response = await request(app, "/api/reports/rep-1", { body: {} });

    assert.equal(response.status, status);
    assert.equal(log.of("warn").length, 0, `${status} should not warn`);
    assert.equal(log.of("error").length, 0, `${status} should not error`);
    assert.equal(log.of("info").length, 1, `${status} should still have its completion line`);
    assert.equal(log.of("info")[0]!.status, status);
  }
});

test("AppError.fields is never logged — it echoes client input by construction", async () => {
  const log = collector();
  const app = buildApp(
    log.sink,
    new AppError("Validation failed", 400, ERROR_CODES.VALIDATION_ERROR, {
      applicationName: "Very Secret Customer Name",
      deliveryDestination: "+919876543210"
    })
  );

  const response = await request(app, "/api/reports/rep-1", { body: {} });

  // The client still receives them — that contract is frozen.
  assert.equal(response.json.error.fields.applicationName, "Very Secret Customer Name");

  const serialized = JSON.stringify(log.lines);
  assert.equal(serialized.includes("Very Secret Customer Name"), false);
  assert.equal(serialized.includes("919876543210"), false);
});

test("a body-parser failure is still translated to 400 VALIDATION_ERROR and logs no error", async () => {
  const log = collector();
  const app = buildApp(log.sink, new Error("unreached"));

  const response = await request(app, "/api/reports/rep-1", {
    method: "POST",
    rawBody: "{ not json",
    headers: { "content-type": "application/json" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
  assert.equal(response.json.error.fields.body, "entity.parse.failed");
  assert.equal(log.of("error").length, 0, "a malformed client request is not a server fault");
});

/* ------------------------------------------------------------- robustness */

test("the error middleware works without the request logger ahead of it", async () => {
  // Milestone 17's suites mount `errorMiddleware` directly, with no requestId
  // on the request. An absent identifier must be dropped, not crash the logger.
  const log = collector();
  const app = buildApp(log.sink, new Error("boom"), false);

  const response = await request(app, "/api/reports/rep-1", { body: {} });

  assert.equal(response.status, 500);
  assert.deepEqual(response.json, {
    success: false,
    message: "An unexpected error occurred.",
    error: { code: "INTERNAL_SERVER_ERROR" }
  });

  const [line] = log.of("error");
  assert.equal("requestId" in line!, false);
  assert.equal(line!.errorMessage, "boom");
});

test("a response whose headers are already sent is delegated, not logged twice", async () => {
  const log = collector();
  const app = express();

  resetLogger(createLogger("debug", { sink: log.sink }));
  app.use(requestLogger({ logger: createLogger("debug", { sink: log.sink }) }));
  app.get("/streamed", (_request, response) => {
    response.status(200);
    response.write("partial");
    throw new Error("after headers");
  });
  app.use(errorMiddleware);

  await request(app, "/streamed").catch(() => undefined);

  assert.equal(log.of("error").length, 0, "headersSent delegates to Express rather than logging a 500");
});
