import assert from "node:assert/strict";
import test from "node:test";

import { app } from "../src/app.js";
import { createLogger, resetLogger, type LogEntry } from "../src/config/logger.js";
import { resetRateLimitCounter } from "../src/infrastructure/redis/rate-limit.repository.js";
import { REQUEST_ID_HEADER } from "../src/shared/middleware/logger.middleware.js";
import { request } from "./helpers/http.js";

/**
 * Milestone 38 — the Excalidraw "Health / Readiness API".
 *
 * Driven against the **real** `app.ts`, because everything this endpoint
 * promises is a property of where it sits in the real middleware chain: that no
 * authentication, no rate limit and no body parser stands in front of it, and
 * that it answers when Redis does not. A hand-built chain could not prove any of
 * that.
 */

resetLogger(createLogger("debug", { sink: () => undefined }));

test.after(() => {
  resetLogger();
  resetRateLimitCounter();
});

/**
 * The counter every other `app.ts` test installs, so the *application* routes
 * behave. The health tests below that matter deliberately replace it with one
 * that throws — proving the probe never reaches it at all.
 */
const anAllowingCounter = (): void => {
  resetRateLimitCounter({ hit: async () => 1 });
};

test("GET /health answers 200 in the frozen Chapter 9 envelope", async () => {
  anAllowingCounter();

  const response = await request(app, "/health", { method: "GET" });

  assert.equal(response.status, 200);
  assert.equal(response.json.success, true);
  assert.equal(response.json.message, "OK");
  assert.equal(response.json.data.status, "ok");
  assert.equal(typeof response.json.data.uptimeSeconds, "number");
  assert.ok(Number.isFinite(Date.parse(response.json.data.timestamp)), "timestamp must be an ISO-8601 instant");
});

test("it is public: no JWT, and an invalid one is ignored rather than rejected", async () => {
  anAllowingCounter();

  const anonymous = await request(app, "/health", { method: "GET" });
  const withGarbage = await request(app, "/health", { method: "GET", token: "not-a-jwt" });

  assert.equal(anonymous.status, 200, "a probe carries no credentials");
  assert.equal(
    withGarbage.status,
    200,
    "authentication must not run at all here — a rejected token would make a healthy instance look unhealthy"
  );
});

test("it answers even when the rate-limit counter is unusable — Redis is never consulted", async () => {
  // The strongest form of "does not depend on Redis": a counter that throws on
  // every call. If any rate-limit layer ran in front of /health, this would
  // surface — either as the Milestone 29 fail-open warn line, or as an error.
  const calls: string[] = [];

  resetRateLimitCounter({
    hit: async (key: string) => {
      calls.push(key);
      throw new Error("Redis is unreachable.");
    }
  });

  const lines: LogEntry[] = [];

  resetLogger(createLogger("debug", { sink: (entry) => lines.push(entry) }));

  try {
    const response = await request(app, "/health", { method: "GET" });

    assert.equal(response.status, 200, "a Redis outage must not make a live process report unhealthy");
    assert.deepEqual(calls, [], "the pre-auth rate limiter must never be reached by a probe");
    assert.equal(
      lines.some((entry) => entry.line.includes("Rate limit counter unavailable")),
      false,
      "not even the fail-open path should run — the probe branches before the limiter"
    );
  } finally {
    resetLogger(createLogger("debug", { sink: () => undefined }));
  }
});

test("a probe is still logged and still carries an X-Request-Id", async () => {
  // The route branches *after* the Operational Logger, which is what the amended
  // MIDDLEWARE ORDER draws — so a probe is correlatable like any other request.
  anAllowingCounter();

  const lines: LogEntry[] = [];

  resetLogger(createLogger("debug", { sink: (entry) => lines.push(entry) }));

  try {
    const response = await request(app, "/health", { method: "GET" });
    const completion = lines.find((entry) => entry.line.includes("Request completed."));

    assert.ok(response.headers[REQUEST_ID_HEADER.toLowerCase()], "every response carries a correlation id");
    assert.ok(completion, "the probe must produce a completion log like any other request");
    assert.match(completion.line, /"route":"\/health"/, "logged as its own route, not as an unmatched path");
    assert.match(completion.line, /"status":200/);
  } finally {
    resetLogger(createLogger("debug", { sink: () => undefined }));
  }
});

test("only GET /health exists — no other method and no other health path", async () => {
  anAllowingCounter();

  // A wrong method falls through to the terminal 404 handler, not to a router.
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const response = await request(app, "/health", { method });

    assert.equal(response.status, 404, `${method} /health must not exist`);
  }

  for (const path of ["/healthz", "/readyz", "/api/health", "/health/live"]) {
    const response = await request(app, path, { method: "GET" });

    assert.equal(response.status, 404, `${path} must not exist — the table defines exactly /health`);
  }
});

test("the endpoint reports process liveness only, and checks no dependency", async () => {
  // Two probes a moment apart must both answer without any infrastructure
  // configured at all — no Firestore, no Redis, no OpenAI, no credentials.
  // Nothing in this file loads config/env.ts, which is the proof: a dependency
  // check would have to reach a composition root to run.
  anAllowingCounter();

  const first = await request(app, "/health", { method: "GET" });
  const second = await request(app, "/health", { method: "GET" });

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.ok(
    second.json.data.uptimeSeconds >= first.json.data.uptimeSeconds,
    "uptime must be monotonic — it is what makes a crash-looping instance visible"
  );
});
