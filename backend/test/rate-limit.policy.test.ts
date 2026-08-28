import assert from "node:assert/strict";
import test from "node:test";

import {
  ENDPOINT_RATE_LIMITS,
  postAuthRateLimitRules,
  preAuthRateLimitRules,
  rateLimitKey,
  RATE_LIMITS,
  RATE_LIMIT_SCOPES,
  RATE_LIMIT_WINDOW_SECONDS,
  resetSeconds,
  resolveTrustProxy,
  resolveTrustProxySetting,
  windowStartMs
} from "../src/config/rate-limit.js";

/**
 * Milestone 29 — the rate-limit policy, tested as the pure thing it is.
 *
 * Every number here is quoted from Architecture_Design.excalidraw's
 * "📘 Rate Limiting" block. If one of these assertions has to be edited, the
 * canvas has to be edited first.
 */

test("the frozen limits are exactly what the architecture states", () => {
  assert.equal(RATE_LIMIT_WINDOW_SECONDS, 60);
  assert.deepEqual(RATE_LIMITS, {
    ip: 100,
    user: 60,
    company: 300,
    chat: 20,
    "generate-tools": 5,
    "test-connection": 10
  });
  assert.deepEqual([...RATE_LIMIT_SCOPES], ["ip", "user", "company", "chat", "generate-tools", "test-connection"]);
});

/* ------------------------------------------------------------- identities */

test("the pre-auth layer counts one rule against the client IP", () => {
  assert.deepEqual(preAuthRateLimitRules("203.0.113.7"), [
    { scope: "ip", identity: "203.0.113.7", limit: 100 }
  ]);
});

test("an undeterminable IP yields no rule rather than a shared bucket", () => {
  // A single "unknown" bucket would let one unidentifiable caller exhaust the
  // budget of every other unidentifiable caller — a limiter that causes the
  // outage it exists to prevent.
  assert.deepEqual(preAuthRateLimitRules(undefined), []);
  assert.deepEqual(preAuthRateLimitRules(""), []);
});

test("the post-auth layer counts the user and the company ceiling", () => {
  assert.deepEqual(
    postAuthRateLimitRules({ method: "GET", path: "/api/analytics", companyId: "cmp-1", userId: "usr-1" }),
    [
      { scope: "user", identity: "cmp-1:usr-1", limit: 60 },
      { scope: "company", identity: "cmp-1", limit: 300 }
    ]
  );
});

test("two users of one company share the company ceiling but not the user limit", () => {
  const a = postAuthRateLimitRules({ method: "GET", path: "/api/analytics", companyId: "cmp-1", userId: "usr-1" });
  const b = postAuthRateLimitRules({ method: "GET", path: "/api/analytics", companyId: "cmp-1", userId: "usr-2" });

  assert.notEqual(a[0]?.identity, b[0]?.identity, "user identities must differ");
  assert.equal(a[1]?.identity, b[1]?.identity, "company identity must be shared");
});

test("the same userId in two companies is never the same identity", () => {
  // Tenant isolation. `companyId` leads the identity, so a userId reused across
  // tenants cannot consume another tenant's budget.
  const a = postAuthRateLimitRules({ method: "GET", path: "/api/analytics", companyId: "cmp-1", userId: "usr-1" });
  const b = postAuthRateLimitRules({ method: "GET", path: "/api/analytics", companyId: "cmp-2", userId: "usr-1" });

  assert.notEqual(a[0]?.identity, b[0]?.identity);
  assert.notEqual(a[1]?.identity, b[1]?.identity);
  assert.notEqual(rateLimitKey(a[0]!, 0), rateLimitKey(b[0]!, 0));
});

/* ------------------------------------------------- endpoint-specific limits */

const ENDPOINT_CASES: Array<[string, string, string, number]> = [
  ["POST", "/api/chat/applications/app-1/messages", "chat", 20],
  ["POST", "/api/integrations/int-1/generate-tools", "generate-tools", 5],
  ["POST", "/api/integrations/int-1/test-connection", "test-connection", 10]
];

for (const [method, path, scope, limit] of ENDPOINT_CASES) {
  test(`${method} ${path} adds the ${scope} limit on top of the general limits`, () => {
    const rules = postAuthRateLimitRules({ method, path, companyId: "cmp-1", userId: "usr-1" });

    // "Endpoint limits are ADDITIONAL stricter limits. They do not replace the
    // general user and company limits" — so three rules, not one.
    assert.equal(rules.length, 3);
    assert.deepEqual(rules.map((rule) => rule.scope), ["user", "company", scope]);
    assert.deepEqual(rules[2], { scope, identity: "cmp-1:usr-1", limit });
  });
}

test("endpoint limits are per user, not per company", () => {
  const rules = postAuthRateLimitRules({
    method: "POST",
    path: "/api/chat/applications/app-1/messages",
    companyId: "cmp-1",
    userId: "usr-1"
  });

  assert.equal(rules[2]?.identity, "cmp-1:usr-1");
});

test("an endpoint rule only applies to its own method", () => {
  const rules = postAuthRateLimitRules({
    method: "GET",
    path: "/api/integrations/int-1/generate-tools",
    companyId: "cmp-1",
    userId: "usr-1"
  });

  assert.equal(rules.length, 2, "a GET on that path is not the expensive POST");
});

test("a near-miss path does not pick up an endpoint limit", () => {
  for (const path of [
    "/api/chat/applications/app-1/messages/extra",
    "/api/chat/applications/messages",
    "/api/integrations/int-1/generate-tools-please",
    "/api/integrations/generate-tools"
  ]) {
    const rules = postAuthRateLimitRules({ method: "POST", path, companyId: "cmp-1", userId: "usr-1" });

    assert.equal(rules.length, 2, `${path} should not match an endpoint rule`);
  }
});

test("every endpoint scope is distinct, so one expensive route cannot spend another's budget", () => {
  const scopes = ENDPOINT_RATE_LIMITS.map((endpoint) => endpoint.scope);

  assert.equal(new Set(scopes).size, scopes.length);
});

/* --------------------------------------------------------- fixed windows */

test("keys carry the window start, so a new minute is a new counter", () => {
  const rule = { scope: "user", identity: "cmp-1:usr-1", limit: 60 } as const;
  const base = 1_800_000_000_000; // an exact minute boundary

  assert.equal(windowStartMs(base), base);
  assert.equal(windowStartMs(base + 59_999), base);
  assert.equal(windowStartMs(base + 60_000), base + 60_000);

  assert.equal(rateLimitKey(rule, base), `ratelimit:user:cmp-1:usr-1:${base}`);
  assert.equal(rateLimitKey(rule, base + 59_999), rateLimitKey(rule, base), "same window, same key");
  assert.notEqual(rateLimitKey(rule, base + 60_000), rateLimitKey(rule, base), "next window, new key");
});

test("keys are namespaced away from every other Redis user in this backend", () => {
  const key = rateLimitKey({ scope: "ip", identity: "203.0.113.7", limit: 100 }, 0);

  assert.ok(key.startsWith("ratelimit:"));
  for (const foreign of ["tools:", "tool-vectors:", "recipient-observed:", "bull:"]) {
    assert.ok(!key.startsWith(foreign));
  }
});

test("reset is the seconds left in the window, never zero", () => {
  const base = 1_800_000_000_000;

  assert.equal(resetSeconds(base), 60);
  assert.equal(resetSeconds(base + 30_000), 30);
  assert.equal(resetSeconds(base + 59_000), 1);
  // A Retry-After of 0 invites a retry certain to be rejected again.
  assert.equal(resetSeconds(base + 59_999), 1);
});

/* ------------------------------------------------------------ trust proxy */

test("TRUST_PROXY is unset by default, leaving Express's own safe default", () => {
  // Trusting every proxy unconditionally would let any client spoof its own
  // pre-auth identity with a forwarded header.
  assert.equal(resolveTrustProxySetting({}), undefined);
  assert.equal(resolveTrustProxy(undefined), undefined);
});

test("TRUST_PROXY accepts Express's own forms", () => {
  assert.equal(resolveTrustProxySetting({ TRUST_PROXY: "true" }), true);
  assert.equal(resolveTrustProxySetting({ TRUST_PROXY: "false" }), false);
  assert.equal(resolveTrustProxySetting({ TRUST_PROXY: "2" }), 2);
  assert.equal(resolveTrustProxySetting({ TRUST_PROXY: "10.0.0.0/8" }), "10.0.0.0/8");
  assert.equal(resolveTrustProxySetting({ TRUST_PROXY: "loopback, 10.0.0.1" }), "loopback, 10.0.0.1");
});

test("a hop count is only parsed from a bare integer", () => {
  assert.equal(resolveTrustProxy("2 hops"), "2 hops");
});
