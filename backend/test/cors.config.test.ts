import assert from "node:assert/strict";
import test from "node:test";

import {
  allowedOriginsSchema,
  CORS_ALLOWED_REQUEST_HEADERS,
  CORS_EXPOSED_RESPONSE_HEADERS,
  CORS_MAX_AGE_SECONDS,
  resolvePlatformOrigins,
  resolveWidgetApplicationId
} from "../src/config/cors.js";

/* --------------------------------------------- Milestone 42: ALLOWED_ORIGINS */

test("a comma-separated list is parsed and trimmed", () => {
  const result = allowedOriginsSchema.safeParse(" http://localhost:3000 , http://localhost:3001 ");

  assert.equal(result.success, true);
  assert.deepEqual(result.data, ["http://localhost:3000", "http://localhost:3001"]);
});

test("unset or empty means an empty list — the closed default", () => {
  // A deployment that forgets the variable gets a dashboard that visibly cannot
  // reach its API, rather than an API any site can call, which is not visible.
  for (const value of [undefined, "", "   ", ",,"]) {
    const result = allowedOriginsSchema.safeParse(value);

    assert.equal(result.success, true, JSON.stringify(value));
    assert.deepEqual(result.data, []);
  }
});

test("a malformed origin fails parsing and names both the variable and the value", () => {
  const result = allowedOriginsSchema.safeParse("http://localhost:3000,https://app.customer.com/");

  assert.equal(result.success, false);

  const message = result.error?.issues[0]?.message ?? "";

  assert.match(message, /ALLOWED_ORIGINS/);
  assert.match(message, /https:\/\/app\.customer\.com\//);
});

test("resolvePlatformOrigins reads process.env and falls back to the closed list", () => {
  const original = process.env.ALLOWED_ORIGINS;

  try {
    process.env.ALLOWED_ORIGINS = "http://localhost:3000";
    assert.deepEqual(resolvePlatformOrigins(), ["http://localhost:3000"]);

    delete process.env.ALLOWED_ORIGINS;
    assert.deepEqual(resolvePlatformOrigins(), []);

    // Invalid configuration must not open the policy up. A real startup fails
    // by name through config/env.ts; this path simply permits nothing.
    process.env.ALLOWED_ORIGINS = "not-an-origin";
    assert.deepEqual(resolvePlatformOrigins(), []);
  } finally {
    if (original === undefined) {
      delete process.env.ALLOWED_ORIGINS;
    } else {
      process.env.ALLOWED_ORIGINS = original;
    }
  }
});

/* ------------------------------------------------------ widget route matching */

test("only the widget's own route shape yields an applicationId", () => {
  assert.equal(resolveWidgetApplicationId("/api/chat/applications/app-1/messages"), "app-1");
  assert.equal(resolveWidgetApplicationId("/api/chat/applications/app-1"), "app-1");

  // Everything else is platform surface: a customer's registered origin must
  // never unlock access control, reports or the rest of the API.
  assert.equal(resolveWidgetApplicationId("/api/access-control/roles"), null);
  assert.equal(resolveWidgetApplicationId("/api/chat/conversations"), null);
  assert.equal(resolveWidgetApplicationId("/api/reports"), null);
  assert.equal(resolveWidgetApplicationId("/api/chat/applications/"), null);
  assert.equal(resolveWidgetApplicationId("/api/chat/applications"), null);
});

test("a percent-encoded applicationId is decoded before it is looked up", () => {
  assert.equal(resolveWidgetApplicationId("/api/chat/applications/app%2F1/messages"), "app/1");
});

/* ------------------------------------------------------- the frozen header set */

test("the header sets match the CORS/ORIGIN POLICY panel exactly", () => {
  assert.deepEqual([...CORS_ALLOWED_REQUEST_HEADERS], ["Authorization", "Content-Type", "X-Request-Id"]);

  assert.deepEqual(
    [...CORS_EXPOSED_RESPONSE_HEADERS],
    ["X-Request-Id", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset", "Retry-After"]
  );

  // Chrome ignores anything above 7200; a larger value would only misstate the
  // policy.
  assert.ok(CORS_MAX_AGE_SECONDS > 0 && CORS_MAX_AGE_SECONDS <= 7200);
});
