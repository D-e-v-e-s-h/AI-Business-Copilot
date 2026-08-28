import assert from "node:assert/strict";
import test from "node:test";

import express from "express";

import { createLogger, resetLogger, type LogEntry } from "../src/config/logger.js";
import { RATE_LIMIT_WINDOW_SECONDS, type RateLimitCounter } from "../src/config/rate-limit.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { requestLogger } from "../src/shared/middleware/logger.middleware.js";
import { postAuthRateLimit, preAuthRateLimit } from "../src/shared/middleware/rateLimit.middleware.js";
import { createToken, testJwtSecret } from "./helpers/fixtures.js";
import { request } from "./helpers/http.js";

/**
 * Milestone 29 — the two rate-limit middlewares, driven over a real HTTP server
 * through the real `errorMiddleware`, so the 429's status, envelope and headers
 * are the ones a client actually receives.
 *
 * The chain is rebuilt here rather than taken from `app.ts` because the counter
 * and the clock have to be injected; `app.routes.test.ts` covers the ordering on
 * the real application.
 */

resetLogger(createLogger("debug", { sink: () => undefined }));

test.after(() => {
  resetLogger();
});

/** In-memory fixed-window counter, keyed exactly as Redis would be. */
class FakeCounter implements RateLimitCounter {
  private readonly counts = new Map<string, number>();

  public readonly keys: string[] = [];

  public failWith?: Error;

  public async hit(key: string, windowSeconds: number): Promise<number> {
    this.keys.push(key);

    if (this.failWith) {
      throw this.failWith;
    }

    assert.equal(windowSeconds, RATE_LIMIT_WINDOW_SECONDS, "the fixed window must be the frozen 60 seconds");

    const next = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, next);

    return next;
  }

  public countFor(keySubstring: string): number {
    let total = 0;
    for (const [key, count] of this.counts) {
      if (key.includes(keySubstring)) {
        total = Math.max(total, count);
      }
    }

    return total;
  }
}

const anAuthenticatedApp = (counter: RateLimitCounter, now: () => number, permission = "chat:conversation:create") => {
  const app = express();

  app.use(requestLogger());
  app.use(express.json());
  app.use(authenticateJwt({ verificationKey: testJwtSecret }));
  app.use(postAuthRateLimit({ counter, now }));
  app.post(
    "/applications/:applicationId/messages",
    requirePermission(permission, { checkPermission: { execute: async () => true } }),
    (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} })
  );
  app.get("/anything", (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} }));
  app.use(errorMiddleware);

  // Mounted so `request.baseUrl` is "/api/chat", which is what the endpoint
  // policy matches on.
  const root = express();
  root.use("/api/chat", app);
  root.use(errorMiddleware);

  return root;
};

const token = async (companyId = "cmp-1", userId = "usr-1"): Promise<string> =>
  createToken({ userId, companyId, role: "Admin" });

/* ------------------------------------------------------ pre-auth IP limiting */

test("the pre-auth layer allows up to 100 requests per IP and rejects the 101st", async () => {
  const counter = new FakeCounter();
  const app = express();

  app.use(preAuthRateLimit({ counter, now: () => 0 }));
  app.get("/probe", (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} }));
  app.use(errorMiddleware);

  for (let attempt = 1; attempt <= 100; attempt += 1) {
    const response = await request(app, "/probe");
    assert.equal(response.status, 200, `request ${attempt} should be allowed`);
  }

  const rejected = await request(app, "/probe");
  assert.equal(rejected.status, 429);
});

test("the pre-auth layer counts against the IP, before any authentication", async () => {
  const counter = new FakeCounter();
  const app = express();

  app.use(preAuthRateLimit({ counter, now: () => 0 }));
  app.use(authenticateJwt({ verificationKey: testJwtSecret }));
  app.get("/probe", (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} }));
  app.use(errorMiddleware);

  // No token: the request is rejected with 401, but it was still counted — which
  // is the point of a pre-auth layer, since credential probing carries no token.
  const response = await request(app, "/probe");

  assert.equal(response.status, 401);
  assert.equal(counter.keys.length, 1);
  assert.match(counter.keys[0]!, /^ratelimit:ip:/);
});

/* ------------------------------------------- authenticated user + company */

test("the authenticated layer allows 60 requests per user and rejects the 61st", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const bearer = await token();

  for (let attempt = 1; attempt <= 60; attempt += 1) {
    const response = await request(app, "/api/chat/anything", { token: bearer });
    assert.equal(response.status, 200, `request ${attempt} should be allowed`);
  }

  const rejected = await request(app, "/api/chat/anything", { token: bearer });
  assert.equal(rejected.status, 429);
});

test("one user's exhausted budget does not reject another user of the same company", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const first = await token("cmp-1", "usr-1");
  const second = await token("cmp-1", "usr-2");

  for (let attempt = 1; attempt <= 61; attempt += 1) {
    await request(app, "/api/chat/anything", { token: first });
  }

  assert.equal((await request(app, "/api/chat/anything", { token: first })).status, 429);
  assert.equal((await request(app, "/api/chat/anything", { token: second })).status, 200);
});

test("the company ceiling rejects at 300 even when no single user is over 60", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);

  // Six users of one company, fifty requests each: nobody exceeds the user limit
  // of 60, and the company's 300 is spent exactly.
  for (let user = 1; user <= 6; user += 1) {
    const bearer = await token("cmp-1", `usr-${user}`);

    for (let attempt = 1; attempt <= 50; attempt += 1) {
      const response = await request(app, "/api/chat/anything", { token: bearer });
      assert.equal(response.status, 200, `user ${user} request ${attempt} should be allowed`);
    }
  }

  const seventh = await token("cmp-1", "usr-7");
  const rejected = await request(app, "/api/chat/anything", { token: seventh });

  assert.equal(rejected.status, 429, "the company ceiling must reject the 301st request");
  assert.equal(counter.countFor("ratelimit:company:cmp-1:"), 301);
});

test("one company's exhausted ceiling never touches another tenant", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);

  for (let user = 1; user <= 6; user += 1) {
    const bearer = await token("cmp-1", `usr-${user}`);
    for (let attempt = 1; attempt <= 50; attempt += 1) {
      await request(app, "/api/chat/anything", { token: bearer });
    }
  }

  assert.equal((await request(app, "/api/chat/anything", { token: await token("cmp-1", "usr-9") })).status, 429);
  assert.equal((await request(app, "/api/chat/anything", { token: await token("cmp-2", "usr-1") })).status, 200);
});

/* ------------------------------------------------ endpoint-specific limits */

test("chat messages are capped at 20 per user, well below the general user limit", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const bearer = await token();

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    const response = await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
    assert.equal(response.status, 200, `chat turn ${attempt} should be allowed`);
  }

  const rejected = await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  assert.equal(rejected.status, 429);
});

test("an endpoint limit is additional: chat turns still spend the general user budget", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const bearer = await token();

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  // Twenty chat turns consumed twenty of the user's sixty general requests, so
  // forty remain — the endpoint limit did not replace the general one.
  assert.equal(counter.countFor("ratelimit:user:cmp-1:usr-1:"), 20);
  assert.equal(counter.countFor("ratelimit:chat:cmp-1:usr-1:"), 20);

  for (let attempt = 1; attempt <= 40; attempt += 1) {
    const response = await request(app, "/api/chat/anything", { token: bearer });
    assert.equal(response.status, 200, `general request ${attempt} should be allowed`);
  }

  assert.equal((await request(app, "/api/chat/anything", { token: bearer })).status, 429);
});

test("a request rejected by its endpoint limit is still counted against the general limits", async () => {
  // Otherwise a caller pinned at one limit could hammer the others for free.
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const bearer = await token();

  for (let attempt = 1; attempt <= 25; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  assert.equal(counter.countFor("ratelimit:chat:cmp-1:usr-1:"), 25);
  assert.equal(counter.countFor("ratelimit:user:cmp-1:usr-1:"), 25);
  assert.equal(counter.countFor("ratelimit:company:cmp-1:"), 25);
});

test("a non-expensive route is not counted against an endpoint scope", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);

  await request(app, "/api/chat/anything", { token: await token() });

  assert.deepEqual(
    counter.keys.map((key) => key.split(":")[1]),
    ["user", "company"]
  );
});

/* --------------------------------------------------- 429 shape and headers */

test("a 429 uses the standard error envelope and the RATE_LIMITED code", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const bearer = await token();

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  const response = await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });

  assert.equal(response.status, 429);
  assert.match(response.contentType, /application\/json/);
  assert.deepEqual(response.json, {
    success: false,
    message: "Too many requests. Please retry shortly.",
    error: { code: "RATE_LIMITED" }
  });
});

test("a 429 carries Retry-After and the three RateLimit headers", async () => {
  const counter = new FakeCounter();
  // 30 seconds into a window, so the reset is a value only the clock can give.
  const app = anAuthenticatedApp(counter, () => 1_800_000_030_000);
  const bearer = await token();

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  const response = await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });

  assert.equal(response.status, 429);
  assert.equal(response.headers["retry-after"], "30");
  assert.equal(response.headers["ratelimit-limit"], "20", "the binding limit is the chat endpoint's");
  assert.equal(response.headers["ratelimit-remaining"], "0");
  assert.equal(response.headers["ratelimit-reset"], "30");
});

test("an allowed response carries the RateLimit headers but no Retry-After", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 1_800_000_000_000);

  const response = await request(app, "/api/chat/anything", { token: await token() });

  assert.equal(response.status, 200);
  assert.equal(response.headers["ratelimit-limit"], "60", "the user limit binds before the company ceiling");
  assert.equal(response.headers["ratelimit-remaining"], "59");
  assert.equal(response.headers["ratelimit-reset"], "60");
  assert.equal(response.headers["retry-after"], undefined);
});

test("the headers describe the most constraining rule, not the last one checked", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 1_800_000_000_000);

  const response = await request(app, "/api/chat/applications/app-1/messages", {
    token: await token(),
    body: {}
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers["ratelimit-limit"], "20");
  assert.equal(response.headers["ratelimit-remaining"], "19");
});

test("a 429 still carries the X-Request-Id correlation id", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const bearer = await token();

  for (let attempt = 1; attempt <= 21; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  const response = await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });

  assert.equal(response.status, 429);
  assert.match(response.headers["x-request-id"] ?? "", /^[0-9a-f-]{36}$/);
});

test("a 429 never discloses which scope was exceeded", async () => {
  // That would tell a caller whether they had hit their own limit or their
  // company's, which is information about other users of the tenant.
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);
  const bearer = await token();

  for (let attempt = 1; attempt <= 21; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  const response = await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });

  for (const leak of ["chat", "company", "cmp-1", "usr-1", "user"]) {
    assert.ok(!response.body.includes(leak), `the 429 body must not mention ${leak}`);
  }
});

/* --------------------------------------------------------- fixed windows */

test("the counter resets when the window rolls over", async () => {
  const counter = new FakeCounter();
  let now = 1_800_000_000_000;
  const app = anAuthenticatedApp(counter, () => now);
  const bearer = await token();

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  assert.equal((await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} })).status, 429);

  // One second past the boundary: a new window, a new key, a fresh budget.
  now += 60_000;

  assert.equal((await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} })).status, 200);
});

test("requests within one window share a key regardless of when they arrive in it", async () => {
  const counter = new FakeCounter();
  let now = 1_800_000_000_000;
  const app = anAuthenticatedApp(counter, () => now);
  const bearer = await token();

  await request(app, "/api/chat/anything", { token: bearer });
  now += 59_999;
  await request(app, "/api/chat/anything", { token: bearer });

  const userKeys = counter.keys.filter((key) => key.startsWith("ratelimit:user:"));
  assert.equal(new Set(userKeys).size, 1, "both requests belong to the same window");
});

/* ------------------------------------------------------------- fail-open */

test("a counter failure allows the request rather than denying it", async () => {
  const counter = new FakeCounter();
  counter.failWith = new Error("Connection is closed.");

  const app = anAuthenticatedApp(counter, () => 0);
  const response = await request(app, "/api/chat/anything", { token: await token() });

  assert.equal(response.status, 200, "a Redis outage must not deny API access");
});

test("the pre-auth layer also fails open", async () => {
  const counter = new FakeCounter();
  counter.failWith = new Error("Connection is closed.");

  const app = express();
  app.use(preAuthRateLimit({ counter, now: () => 0 }));
  app.get("/probe", (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} }));
  app.use(errorMiddleware);

  assert.equal((await request(app, "/probe")).status, 200);
});

test("a fail-open response sets no RateLimit headers, rather than fabricating counts", async () => {
  const counter = new FakeCounter();
  counter.failWith = new Error("Connection is closed.");

  const app = anAuthenticatedApp(counter, () => 0);
  const response = await request(app, "/api/chat/anything", { token: await token() });

  assert.equal(response.headers["ratelimit-limit"], undefined);
  assert.equal(response.headers["ratelimit-remaining"], undefined);
  assert.equal(response.headers["ratelimit-reset"], undefined);
});

test("a fail-open is logged through the operational logger, with identifiers only and never an IP", async () => {
  const entries: LogEntry[] = [];
  const log = createLogger("debug", { sink: (entry) => entries.push(entry) });

  const counter = new FakeCounter();
  counter.failWith = new Error("Connection is closed.");

  const app = express();
  app.use(preAuthRateLimit({ counter, logger: log, now: () => 0 }));
  app.get("/probe", (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} }));
  app.use(errorMiddleware);

  await request(app, "/probe");

  const line = entries.find((entry) => entry.line.includes("Rate limit counter unavailable"));
  assert.ok(line, "the fail-open must be visible to an operator");
  assert.equal(line.level, "warn");
  assert.equal(line.stream, "stderr");

  const payload = JSON.parse(line.line) as Record<string, unknown>;
  assert.equal(payload.scopes, "ip");
  assert.equal(payload.errorMessage, "Connection is closed.");
  // The pre-auth identity is a client IP; the "identifiers only" rule gives no
  // licence to record it, so it must not appear anywhere in the line.
  assert.ok(!line.line.includes("127.0.0.1"), "a client IP must never be logged");
  assert.ok(!("identity" in payload));
});

/* ---------------------------------- interaction with authn / authz (M6, M7) */

test("an unauthenticated request is still 401, not 429, and is never counted by the post-auth layer", async () => {
  const counter = new FakeCounter();
  const app = anAuthenticatedApp(counter, () => 0);

  const response = await request(app, "/api/chat/anything");

  assert.equal(response.status, 401);
  assert.deepEqual(response.json, { success: false, message: "Unauthorized", error: { code: "UNAUTHORIZED" } });
  assert.equal(counter.keys.length, 0, "there is no verified identity to count against");
});

test("rate limiting runs before authorization, so a shed request never reaches a permission lookup", async () => {
  const counter = new FakeCounter();
  let permissionLookups = 0;

  const app = express();
  const inner = express();

  inner.use(authenticateJwt({ verificationKey: testJwtSecret }));
  inner.use(postAuthRateLimit({ counter, now: () => 0 }));
  inner.post(
    "/applications/:applicationId/messages",
    requirePermission("chat:conversation:create", {
      checkPermission: {
        execute: async () => {
          permissionLookups += 1;

          return true;
        }
      }
    }),
    (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} })
  );
  app.use("/api/chat", inner);
  app.use(errorMiddleware);

  const bearer = await token();

  for (let attempt = 1; attempt <= 21; attempt += 1) {
    await request(app, "/api/chat/applications/app-1/messages", { token: bearer, body: {} });
  }

  assert.equal(permissionLookups, 20, "the 21st request must be shed before the permission check");
});

test("a permission denial is still 403, unaffected by rate limiting", async () => {
  const counter = new FakeCounter();
  const app = express();
  const inner = express();

  inner.use(authenticateJwt({ verificationKey: testJwtSecret }));
  inner.use(postAuthRateLimit({ counter, now: () => 0 }));
  inner.get(
    "/anything",
    requirePermission("analytics:view", { checkPermission: { execute: async () => false } }),
    (_request, response) => response.status(200).json({ success: true, message: "ok", data: {} })
  );
  app.use("/api/chat", inner);
  app.use(errorMiddleware);

  const response = await request(app, "/api/chat/anything", { token: await token() });

  assert.equal(response.status, 403);
  assert.deepEqual(response.json, { success: false, message: "Forbidden", error: { code: "FORBIDDEN" } });
  // Counted all the same: a 403 still consumed a request.
  assert.equal(counter.keys.length, 2);
});
