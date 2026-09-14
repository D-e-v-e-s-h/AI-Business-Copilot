import assert from "node:assert/strict";
import test from "node:test";

import { app } from "../src/app.js";
import { createLogger, resetLogger } from "../src/config/logger.js";
import { resetRateLimitCounter } from "../src/infrastructure/redis/rate-limit.repository.js";
import { accessControlRoutes } from "../src/modules/ai-roles/routes/access-control.routes.js";
import { activityLogRoutes } from "../src/modules/activity-logs/routes/activity-log.routes.js";
import { analyticsRoutes } from "../src/modules/analytics/routes/analytics.routes.js";
import { chatRoutes } from "../src/modules/chat/routes/chat.routes.js";
import { integrationRoutes } from "../src/modules/integrations/routes/integration.routes.js";
import { notificationRoutes } from "../src/modules/notifications/routes/notification.routes.js";
import { reportRoutes } from "../src/modules/reports/routes/report.routes.js";
import { reportSettingsRoutes } from "../src/modules/report-settings/routes/report-settings.routes.js";
import { request } from "./helpers/http.js";

/**
 * Milestone 17 — application-level verification against the *real* `app.ts` and
 * the *real* route files.
 *
 * Every other HTTP test in this suite rebuilds the middleware chain by hand in
 * order to inject fakes, which means a mistake in an actual route file — a
 * wrong mount path, a missing middleware, an unintended endpoint — would not
 * fail any of them. These tests close that gap without needing any
 * infrastructure: authentication is the first middleware on every router, so an
 * unauthenticated request proves the route is mounted and ordered correctly and
 * still stops long before a controller reaches a composition root.
 */

/**
 * These tests drive the real `app.ts`, which resolves the real application
 * logger — so every probe below would otherwise print a JSON line to the test
 * runner's own stdout. The logging itself is asserted by
 * `logger.middleware.test.ts` and `error.middleware.test.ts`; what this suite
 * asserts about it is structural (the ordering test) and header-level.
 */
resetLogger(createLogger("debug", { sink: () => undefined }));

/**
 * Milestone 29. The real `app.ts` now rate limits before authentication, and the
 * default counter resolves the shared Redis client — which imports
 * `config/env.ts`, which exits the process when the environment is incomplete.
 * These tests deliberately run with no infrastructure at all, so the counter is
 * installed here through the same seam `resetLogger` uses. It always allows:
 * limiting behaviour is asserted by `rateLimit.middleware.test.ts`, and what this
 * suite asserts about it is structural.
 */
resetRateLimitCounter({ hit: async () => 1 });

test.after(() => {
  resetLogger();
  resetRateLimitCounter();
});

/** The frozen REST surface: Architecture_Design.excalidraw's API tables. */
const EXPECTED_ROUTES = {
  "/api/integrations": {
    router: integrationRoutes,
    routes: [
      "post /",
      "get /",
      "get /:integrationId",
      "patch /:integrationId",
      "patch /:integrationId/activate",
      "patch /:integrationId/deactivate",
      "get /:integrationId/status",
      "post /:integrationId/test-connection",
      "post /:integrationId/generate-tools"
    ]
  },
  "/api/chat": {
    router: chatRoutes,
    // The full frozen Chat API table: the send-message row on chatRoutes itself,
    // plus the conversation and message rows contributed by the two sub-routers
    // it mounts (Milestone 19).
    routes: [
      "post /applications/:applicationId/messages",
      "get /conversations",
      "get /conversations/:conversationId",
      "patch /conversations/:conversationId",
      "patch /conversations/:conversationId/archive",
      "delete /conversations/:conversationId",
      "get /conversations/:conversationId/messages",
      "get /messages/:messageId"
    ]
  },
  "/api/analytics": {
    router: analyticsRoutes,
    routes: ["get /", "get /:analyticsId", "get /application/:applicationId"]
  },
  "/api/report-settings": {
    router: reportSettingsRoutes,
    routes: ["post /", "get /:applicationId", "patch /:reportSettingId"]
  },
  // Milestone 27. Exactly the two rows of the frozen REPORTS APIS table.
  // Reports are produced by the scheduled pipeline and removed by retention, so
  // there is deliberately no POST/PATCH/DELETE here for this assertion to find.
  "/api/reports": {
    router: reportRoutes,
    routes: ["get /", "get /:reportId"]
  },
  // Milestone 20. Two read-only rows, exactly as the frozen ACTIVITY LOGS APIs
  // table defines them — activity logs are written by business operations
  // through an internal port, never by a client, so there is deliberately no
  // POST/PATCH/DELETE here for this assertion to find.
  "/api/activity-logs": {
    router: activityLogRoutes,
    routes: ["get /", "get /:activityLogId"]
  },
  // Milestone 21. Exactly the six rows of the frozen NOTIFICATION APIs table —
  // notifications are created by business operations through an internal port,
  // never by a client, so there is deliberately no POST here for this assertion
  // to find.
  "/api/notifications": {
    router: notificationRoutes,
    routes: [
      "get /",
      "get /:notificationId",
      "patch /:notificationId/read",
      "patch /read-all",
      "delete /:notificationId",
      "delete /"
    ]
  },
  // Milestone 22. The frozen ACCESS CONTROL APIs block — six AI Roles rows and
  // three AI Permissions rows — contributed by two sub-routers that this mount's
  // parent router authenticates once, the same shape as /api/chat. There is no
  // delete row for either resource: the frozen tables define none, and the
  // matrix has no `role:delete`, so deactivation is a role's off switch.
  "/api/access-control": {
    router: accessControlRoutes,
    routes: [
      "post /roles",
      "get /roles",
      "get /roles/:roleId",
      "patch /roles/:roleId",
      "patch /roles/:roleId/activate",
      "patch /roles/:roleId/deactivate",
      "get /permissions",
      "get /roles/:roleId/permissions",
      "patch /roles/:roleId/permissions"
    ]
  }
} as const;

type RouterLayer = {
  route?: { path: string; methods: Record<string, boolean>; stack: unknown[] };
  handle?: unknown;
};

const layersOf = (router: unknown): RouterLayer[] => (router as { stack: RouterLayer[] }).stack;

/** A layer added by `.use(subRouter)` — its handler is itself a router with a stack. */
const nestedRouterOf = (layer: RouterLayer): unknown =>
  Array.isArray((layer.handle as { stack?: unknown } | undefined)?.stack) ? layer.handle : undefined;

/**
 * Every route a router exposes, including those contributed by sub-routers it
 * mounts. The chat router mounts its conversation and message sub-routers at
 * its own root, so their paths are already the full paths under `/api/chat`.
 */
const routeSignatures = (router: unknown): string[] =>
  layersOf(router).flatMap((layer) => {
    if (layer.route) {
      return Object.keys(layer.route.methods).map((method) => `${method} ${layer.route!.path}`);
    }

    const nested = nestedRouterOf(layer);

    return nested ? routeSignatures(nested) : [];
  });

/** Every `route` layer of a router and of the sub-routers it mounts. */
const routeLayers = (router: unknown): Array<Required<Pick<RouterLayer, "route">>> =>
  layersOf(router).flatMap((layer) => {
    if (layer.route) {
      return [layer as Required<Pick<RouterLayer, "route">>];
    }

    const nested = nestedRouterOf(layer);

    return nested ? routeLayers(nested) : [];
  });

/** Concrete request paths, one per mounted route, for the auth-boundary sweep. */
const PROBE_PATHS: Array<[string, string]> = [
  ["POST", "/api/integrations"],
  ["GET", "/api/integrations"],
  ["GET", "/api/integrations/int-1"],
  ["PATCH", "/api/integrations/int-1"],
  ["PATCH", "/api/integrations/int-1/activate"],
  ["PATCH", "/api/integrations/int-1/deactivate"],
  ["GET", "/api/integrations/int-1/status"],
  ["POST", "/api/integrations/int-1/test-connection"],
  ["POST", "/api/integrations/int-1/generate-tools"],
  ["POST", "/api/chat/applications/app-1/messages"],
  ["GET", "/api/chat/conversations"],
  ["GET", "/api/chat/conversations/conv-1"],
  ["PATCH", "/api/chat/conversations/conv-1"],
  ["PATCH", "/api/chat/conversations/conv-1/archive"],
  ["DELETE", "/api/chat/conversations/conv-1"],
  ["GET", "/api/chat/conversations/conv-1/messages"],
  ["GET", "/api/chat/messages/msg-1"],
  ["GET", "/api/analytics"],
  ["GET", "/api/analytics/ana-1"],
  ["GET", "/api/analytics/application/app-1"],
  ["POST", "/api/report-settings"],
  ["GET", "/api/report-settings/app-1"],
  ["PATCH", "/api/report-settings/rs-1"],
  ["GET", "/api/reports"],
  ["GET", "/api/reports/report:rs-1:2026-08-08"],
  ["GET", "/api/activity-logs"],
  ["GET", "/api/activity-logs/log-1"],
  ["GET", "/api/notifications"],
  ["GET", "/api/notifications/not-1"],
  ["PATCH", "/api/notifications/not-1/read"],
  ["PATCH", "/api/notifications/read-all"],
  ["DELETE", "/api/notifications/not-1"],
  ["DELETE", "/api/notifications"],
  ["POST", "/api/access-control/roles"],
  ["GET", "/api/access-control/roles"],
  ["GET", "/api/access-control/roles/role-1"],
  ["PATCH", "/api/access-control/roles/role-1"],
  ["PATCH", "/api/access-control/roles/role-1/activate"],
  ["PATCH", "/api/access-control/roles/role-1/deactivate"],
  ["GET", "/api/access-control/permissions"],
  ["GET", "/api/access-control/roles/role-1/permissions"],
  ["PATCH", "/api/access-control/roles/role-1/permissions"]
];

test("app.ts mounts exactly the frozen REST surface — no unintended routes", () => {
  for (const [mountPath, { router, routes }] of Object.entries(EXPECTED_ROUTES)) {
    assert.deepEqual(
      routeSignatures(router).sort(),
      [...routes].sort(),
      `${mountPath} exposes a different set of routes than the architecture defines`
    );
  }

  const total = Object.values(EXPECTED_ROUTES).reduce((sum, { routes }) => sum + routes.length, 0);
  assert.equal(total, PROBE_PATHS.length, "every mounted route must be probed below");
});

test("every route runs authentication → authorization → validation → controller", () => {
  for (const [mountPath, { router }] of Object.entries(EXPECTED_ROUTES)) {
    const layers = layersOf(router);

    // The router-level authenticateJwt() is registered with .use() before any
    // route, so it is the first layer and carries no `route`. Sub-routers are
    // mounted after it and therefore inherit it — which is why they must not
    // (and do not) register an authentication middleware of their own.
    assert.equal(layers[0]?.route, undefined, `${mountPath} does not authenticate before its first route`);

    for (const layer of routeLayers(router)) {
      assert.equal(
        layer.route.stack.length,
        3,
        `${mountPath} ${layer.route.path} should have exactly requirePermission → validateRequest → controller`
      );
    }
  }
});

test("every mount rate limits and records the caller, in that order, straight after authenticating", () => {
  // Milestone 25 + Milestone 29. Two guarantees on the real route files:
  //
  //  - The directory is only as complete as the surface that feeds it, so a
  //    router that authenticates but forgets to observe would silently shrink
  //    the audience of every scheduled notification for that tenant.
  //  - A router that authenticates but forgets postAuthRateLimit() would leave
  //    that whole module uncounted against the user and company ceilings, with
  //    nothing else failing.
  //
  // The order is the frozen MIDDLEWARE ORDER's: JWT Auth -> Post-auth Rate
  // Limit -> ... The limiter is ahead of the observation deliberately, so a shed
  // request does no work at all.
  for (const [mountPath, { router }] of Object.entries(EXPECTED_ROUTES)) {
    const middlewareLayers = layersOf(router).filter((layer) => !layer.route && !nestedRouterOf(layer));

    assert.equal(
      middlewareLayers.length,
      3,
      `${mountPath} should register exactly authenticateJwt() then postAuthRateLimit() then observeNotificationRecipient()`
    );

    // All three are registered with .use() before any route or sub-router, so
    // they are the first three layers and every path beneath the mount inherits
    // them.
    const [first, second, third] = layersOf(router);
    assert.equal(first?.route, undefined, `${mountPath} does not authenticate before its first route`);
    assert.equal(second?.route, undefined, `${mountPath} does not rate limit before its first route`);
    assert.equal(third?.route, undefined, `${mountPath} does not observe before its first route`);
    assert.equal(nestedRouterOf(third!), undefined, `${mountPath} mounts a sub-router before observing`);

    assert.equal(
      (second?.handle as { name?: string } | undefined)?.name,
      "postAuthRateLimitMiddleware",
      `${mountPath} must rate limit immediately after authenticating`
    );
  }
});

test("every mounted route rejects an unauthenticated request with the standard 401 envelope", async () => {
  for (const [method, path] of PROBE_PATHS) {
    const response = await request(app, path, { method });

    assert.equal(response.status, 401, `${method} ${path} should require authentication`);
    assert.match(response.contentType, /application\/json/);
    assert.deepEqual(response.json, {
      success: false,
      message: "Unauthorized",
      error: { code: "UNAUTHORIZED" }
    });
  }
});

test("an unknown route returns the standard 404 NOT_FOUND envelope, not Express's HTML page", async () => {
  const response = await request(app, "/api/does-not-exist");

  assert.equal(response.status, 404);
  assert.match(response.contentType, /application\/json/);
  assert.deepEqual(response.json, {
    success: false,
    message: "Route not found.",
    error: { code: "NOT_FOUND" }
  });
  assert.doesNotMatch(response.body, /<html/i);
});

test("an unknown path under a mounted router answers 401, not an HTML page", async () => {
  // Each router registers authenticateJwt() with .use(), so it covers every
  // path beneath its mount point — including ones that match no route. An
  // unauthenticated caller therefore gets 401 rather than a 404 that would
  // reveal which sub-paths exist. Either way the response is the frozen JSON
  // envelope, never Express's built-in HTML error page.
  const response = await request(app, "/api/integrations/int-1/not-a-real-action", { method: "POST" });

  assert.equal(response.status, 401);
  assert.equal(response.json.error.code, "UNAUTHORIZED");
  assert.doesNotMatch(response.body, /<html/i);
});

test("a malformed JSON body returns 400 VALIDATION_ERROR, not 500", async () => {
  const response = await request(app, "/api/chat/applications/app-1/messages", {
    method: "POST",
    rawBody: "{ this is not json",
    headers: { "content-type": "application/json" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.json.success, false);
  assert.equal(response.json.message, "Validation failed");
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
  assert.equal(response.json.error.fields.body, "entity.parse.failed");
});

test("an oversized request body returns 400 VALIDATION_ERROR, not 500 or 413", async () => {
  const response = await request(app, "/api/chat/applications/app-1/messages", {
    method: "POST",
    rawBody: JSON.stringify({ message: "x".repeat(1_200_000) }),
    headers: { "content-type": "application/json" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
  assert.equal(response.json.error.fields.body, "entity.too.large");
});

test("body-parser failures are rejected before authentication, so no token is required to observe them", async () => {
  // Body parsing happens at the app level, ahead of every router. The point is
  // that the client still gets the frozen 400 envelope rather than a 401 that
  // hides the real problem or a 500 that blames the server.
  const response = await request(app, "/api/report-settings", {
    method: "POST",
    rawBody: "{{{",
    headers: { "content-type": "application/json" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
});

test("responses do not advertise the server implementation", async () => {
  const response = await request(app, "/api/analytics");

  assert.equal(response.status, 401);
  assert.equal(response.body.includes("Express"), false);
});

/* ------------------------------------------- Milestone 28: operational logging */

test("the operational logger is the very first middleware on the real app", () => {
  // Architecture_Design.excalidraw MIDDLEWARE ORDER:
  //   Request → Operational Logger → JWT Authentication Middleware → …
  //
  // Asserted against the real `app.ts` rather than a rebuilt chain, because the
  // position is the whole guarantee: registered even one line later — after
  // express.json — a malformed body would be answered with no requestId and no
  // completion log, and nobody would notice.
  const [first] = layersOf(app.router ?? (app as unknown as { _router: unknown })._router);

  assert.equal(first?.route, undefined, "the first layer must be middleware, not a route");
  assert.equal(
    (first?.handle as { name?: string } | undefined)?.name,
    "requestLoggerMiddleware",
    "requestLogger() must be registered before express.json and before every router"
  );
});

/* ------------------------------------------------ Milestone 29: rate limiting */

test("the pre-auth rate limiter follows the logger, the health branch and CORS, before express.json", () => {
  // Architecture_Design.excalidraw MIDDLEWARE ORDER, as amended by Milestones
  // 38 and 42:
  //   Request -> Operational Logger |-- GET /health --> Health Controller
  //                                 v
  //                               CORS -> Pre-auth Rate Limit -> JWT Auth -> ...
  //
  // Position is the guarantee again: mounted after express.json, a flood of
  // malformed bodies would be parsed before being shed; mounted before the
  // logger, a shed request would carry no requestId and produce no completion
  // log. Milestone 38 inserts the health router, because a probe must answer
  // before anything that could shed it; Milestone 42 inserts CORS, because a
  // preflight carries no JWT and no body and must never be shed, parsed or
  // authenticated.
  const layers = layersOf(app.router ?? (app as unknown as { _router: unknown })._router);
  const names = layers.map((layer) => (layer.handle as { name?: string } | undefined)?.name);

  const loggerIndex = names.indexOf("requestLoggerMiddleware");
  const corsIndex = names.indexOf("corsMiddlewareHandler");
  const limiterIndex = names.indexOf("preAuthRateLimitMiddleware");
  const jsonIndex = names.findIndex((name) => name === "jsonParser");

  assert.equal(loggerIndex, 0, "the operational logger must still run first");
  assert.equal(corsIndex, 2, "CORS must follow the logger and the health branch");
  assert.equal(limiterIndex, 3, "the pre-auth rate limiter must follow CORS");
  assert.ok(jsonIndex > limiterIndex, "express.json must be registered after the pre-auth rate limiter");

  // The layer between them is the health router, and it carries the /health
  // route: asserting the index alone would pass if something unrelated were
  // inserted there.
  const healthLayer = layers[1]!;

  assert.deepEqual(
    routeSignatures(nestedRouterOf(healthLayer)),
    ["get /health"],
    "the layer between the logger and CORS must be the health router"
  );
});

/* --------------------------------------------------- Milestone 42: CORS */

test("a preflight on the real app is answered before auth, the rate limit and every router", async () => {
  // The end-to-end version of the order assertion above. Mounted anywhere later,
  // this OPTIONS would be answered 401 by the authenticator — it carries no JWT,
  // because the browser has not made the real request yet.
  const original = process.env.ALLOWED_ORIGINS;
  process.env.ALLOWED_ORIGINS = "http://localhost:3000";

  try {
    const allowed = await request(app, "/api/reports", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:3000", "Access-Control-Request-Method": "GET" }
    });

    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers["access-control-allow-origin"], "http://localhost:3000");
    assert.equal(
      allowed.headers["access-control-expose-headers"],
      "X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After"
    );
    assert.equal(allowed.headers["access-control-allow-headers"], "Authorization, Content-Type, X-Request-Id");
    assert.ok(Number(allowed.headers["access-control-max-age"]) > 0);
    assert.equal(allowed.headers["access-control-allow-credentials"], undefined);

    // Still logged and correlatable: CORS sits after the operational logger.
    assert.ok(allowed.headers["x-request-id"]);

    const refused = await request(app, "/api/reports", {
      method: "OPTIONS",
      headers: { Origin: "https://attacker.example", "Access-Control-Request-Method": "GET" }
    });

    assert.equal(refused.status, 204);
    assert.equal(refused.headers["access-control-allow-origin"], undefined);
  } finally {
    if (original === undefined) {
      delete process.env.ALLOWED_ORIGINS;
    } else {
      process.env.ALLOWED_ORIGINS = original;
    }
  }
});

test("a disallowed origin still gets the normal response, because CORS is not authorization", async () => {
  const original = process.env.ALLOWED_ORIGINS;
  process.env.ALLOWED_ORIGINS = "http://localhost:3000";

  try {
    // 401 is what this path returns without a token; the point is that CORS did
    // not turn it into something else for a non-browser caller.
    const response = await request(app, "/api/analytics", { headers: { Origin: "https://attacker.example" } });

    assert.equal(response.status, 401);
    assert.equal(response.headers["access-control-allow-origin"], undefined);
    assert.match(response.headers.vary ?? "", /Origin/);
  } finally {
    if (original === undefined) {
      delete process.env.ALLOWED_ORIGINS;
    } else {
      process.env.ALLOWED_ORIGINS = original;
    }
  }
});

test("/health sits above CORS and is unaffected by it", async () => {
  // An operational probe, not part of the browser-facing API surface.
  const response = await request(app, "/health", { headers: { Origin: "https://attacker.example" } });

  assert.equal(response.status, 200);
  assert.equal(response.headers["access-control-allow-origin"], undefined);
});

test("every response carries an X-Request-Id, whatever its status", async () => {
  const probes: Array<[string, string, number]> = [
    ["GET", "/api/analytics", 401],
    ["GET", "/api/does-not-exist", 404],
    ["GET", "/api/integrations/int-1/not-a-real-action", 401]
  ];

  const seen = new Set<string>();

  for (const [method, path, expectedStatus] of probes) {
    const response = await request(app, path, { method });

    assert.equal(response.status, expectedStatus);

    const requestId = response.headers["x-request-id"];
    assert.match(
      requestId ?? "",
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      `${method} ${path} should carry a generated requestId`
    );
    seen.add(requestId!);
  }

  assert.equal(seen.size, probes.length, "each request must get its own id");
});

test("a client-supplied X-Request-Id is echoed only when it is valid and bounded", async () => {
  const accepted = await request(app, "/api/analytics", { headers: { "X-Request-Id": "trace_abc-123" } });
  assert.equal(accepted.headers["x-request-id"], "trace_abc-123");

  const rejected = await request(app, "/api/analytics", { headers: { "X-Request-Id": "not valid" } });
  assert.notEqual(rejected.headers["x-request-id"], "not valid");

  const tooLong = await request(app, "/api/analytics", { headers: { "X-Request-Id": "a".repeat(129) } });
  assert.notEqual(tooLong.headers["x-request-id"], "a".repeat(129));
});
