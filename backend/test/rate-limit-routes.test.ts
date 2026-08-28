import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { createLogger, resetLogger } from "../src/config/logger.js";
import { ENDPOINT_RATE_LIMITS, postAuthRateLimitRules } from "../src/config/rate-limit.js";
import { chatRoutes } from "../src/modules/chat/routes/chat.routes.js";
import { integrationRoutes } from "../src/modules/integrations/routes/integration.routes.js";

/**
 * Milestone 29 — the endpoint drift pin, in the `firestore-indexes.test.ts` (M23)
 * and `log-safety.test.ts` (M28) tradition.
 *
 * The three stricter endpoint limits are matched on the *path*, because the
 * post-auth limiter runs before Express has selected a route — which is what lets
 * it shed load before any per-route work. The cost of that is a second place
 * where a route pattern is written down, so a route renamed on one side and not
 * the other would silently drop its limit back to the general 60/minute with
 * nothing failing.
 *
 * This test is that alarm: every configured endpoint rule must correspond to a
 * route that actually exists, and the pattern must actually match a URL for it.
 */

resetLogger(createLogger("debug", { sink: () => undefined }));

test.after(() => {
  resetLogger();
});

type RouterLayer = {
  handle?: unknown;
  route?: { path: string; methods: Record<string, boolean> };
};

const layersOf = (router: unknown): RouterLayer[] => (router as { stack: RouterLayer[] }).stack;

const nestedRouterOf = (layer: RouterLayer): unknown =>
  Array.isArray((layer.handle as { stack?: unknown } | undefined)?.stack) ? layer.handle : undefined;

const routesOf = (router: unknown, mount: string): string[] =>
  layersOf(router).flatMap((layer) => {
    if (layer.route) {
      return Object.keys(layer.route.methods).map(
        (method) => `${method.toUpperCase()} ${mount}${layer.route!.path === "/" ? "" : layer.route!.path}`
      );
    }

    const nested = nestedRouterOf(layer);

    return nested ? routesOf(nested, mount) : [];
  });

const MOUNTED_ROUTES = [
  ...routesOf(integrationRoutes, "/api/integrations"),
  ...routesOf(chatRoutes, "/api/chat")
];

for (const endpoint of ENDPOINT_RATE_LIMITS) {
  test(`the ${endpoint.scope} limit still points at a real mounted route`, () => {
    assert.ok(
      MOUNTED_ROUTES.includes(endpoint.routePattern),
      `${endpoint.routePattern} is no longer a mounted route — the ${endpoint.scope} rate limit would silently stop applying`
    );
  });

  test(`the ${endpoint.scope} pattern matches a concrete URL of that route`, () => {
    // A declared route pattern proves the route exists; this proves the regex
    // that actually does the matching agrees with it.
    const concrete = endpoint.routePattern
      .replace(/^[A-Z]+ /, "")
      .replace(/:[A-Za-z]+/g, "id-1");

    assert.ok(endpoint.path.test(concrete), `${endpoint.path} does not match ${concrete}`);

    const rules = postAuthRateLimitRules({
      method: endpoint.method,
      path: concrete,
      companyId: "cmp-1",
      userId: "usr-1"
    });

    assert.deepEqual(
      rules.map((rule) => rule.scope),
      ["user", "company", endpoint.scope],
      "the endpoint rule must be added on top of the general limits"
    );
  });
}

test("every expensive route the architecture names has an endpoint limit", () => {
  // The three the Excalidraw's "📘 Rate Limiting" block lists by name. A fourth
  // expensive route added later without a limit should fail here, not in
  // production.
  assert.deepEqual(
    ENDPOINT_RATE_LIMITS.map((endpoint) => endpoint.routePattern).sort(),
    [
      "POST /api/chat/applications/:applicationId/messages",
      "POST /api/integrations/:integrationId/generate-tools",
      "POST /api/integrations/:integrationId/test-connection"
    ].sort()
  );
});

/* ------------------------------------------------------- BullMQ exemption */

const SOURCE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);

    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith(".ts") ? [full] : [];
  });

const relative = (file: string): string => path.relative(SOURCE_ROOT, file).split(path.sep).join("/");

const FILES = sourceFiles(SOURCE_ROOT).map((file) => ({ path: relative(file), text: readFileSync(file, "utf8") }));

/**
 * An actual import of the middleware, not a mention of its name — the repository
 * names it in a comment explaining where the fail-open decision lives, and prose
 * about a module is not a dependency on it.
 */
const imports = (text: string): boolean => /(?:from|import\()\s*"[^"]*rateLimit\.middleware\.js"/.test(text);

test("scheduled jobs are exempt because nothing on their path imports the rate limiter", () => {
  // The frozen exemption — "BullMQ workers ... never traverse Express and are
  // therefore not rate limited" — is a property of the architecture, not a flag.
  // This asserts it is still true rather than merely still intended: a job that
  // acquired the middleware would be counting a tenant's own scheduled report
  // against that tenant's interactive budget.
  const offenders = FILES.filter(
    (file) =>
      (file.path.startsWith("jobs/") || file.path.startsWith("infrastructure/queue/")) && imports(file.text)
  );

  assert.deepEqual(offenders.map((file) => file.path), []);
});

test("the rate-limit middleware is imported only by app.ts and the route files", () => {
  const importers = FILES.filter(
    (file) => imports(file.text)
  ).map((file) => file.path);

  const unexpected = importers.filter((file) => file !== "app.ts" && !/^modules\/.+\/routes\/.+\.routes\.ts$/.test(file));

  assert.deepEqual(unexpected, [], "rate limiting belongs at the HTTP edge only");
});

test("every authenticated router mounts the post-auth limiter", () => {
  // `.use(authenticateJwt())` rather than a mention of the name: the four
  // sub-routers (conversation, message, ai-role, ai-permission) describe the
  // parent's authentication in a comment and register none of their own, and
  // they inherit the parent's limiter for the same reason.
  const routers = FILES.filter((file) => /^modules\/.+\/routes\/.+\.routes\.ts$/.test(file.path));
  const authenticating = routers.filter((file) => /\.use\(authenticateJwt\(\)\);/.test(file.text));

  assert.equal(authenticating.length, 8, "expected the eight mounted API routers");

  const missing = authenticating
    .filter((file) => !file.text.includes("postAuthRateLimit()"))
    .map((file) => file.path);

  assert.deepEqual(missing, []);
});
