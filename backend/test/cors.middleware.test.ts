import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";

import { corsMiddleware, type CorsOptions } from "../src/shared/middleware/cors.middleware.js";

const PLATFORM_ORIGINS = ["http://localhost:3000", "http://localhost:3001"];

const WIDGET_PATH = "/api/chat/applications/app-1/messages";

type Probe = {
  status: number;
  headers: Record<string, string | undefined>;
  reachedRoute: boolean;
};

const probe = async (
  path: string,
  init: { method?: string; origin?: string; requestMethod?: string },
  options: CorsOptions
): Promise<Probe> => {
  let reachedRoute = false;

  const app = express();

  app.use(corsMiddleware(options));
  app.use((_request, response) => {
    reachedRoute = true;
    response.status(200).json({ success: true });
  });

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const headers: Record<string, string> = {};

    if (init.origin !== undefined) {
      headers.Origin = init.origin;
    }

    if (init.requestMethod !== undefined) {
      headers["Access-Control-Request-Method"] = init.requestMethod;
    }

    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: init.method ?? "GET",
      headers
    });

    // Drain, so the socket closes before the server does.
    await response.arrayBuffer();

    return {
      status: response.status,
      headers: {
        allowOrigin: response.headers.get("access-control-allow-origin") ?? undefined,
        allowMethods: response.headers.get("access-control-allow-methods") ?? undefined,
        allowHeaders: response.headers.get("access-control-allow-headers") ?? undefined,
        exposeHeaders: response.headers.get("access-control-expose-headers") ?? undefined,
        maxAge: response.headers.get("access-control-max-age") ?? undefined,
        allowCredentials: response.headers.get("access-control-allow-credentials") ?? undefined,
        vary: response.headers.get("vary") ?? undefined
      },
      reachedRoute
    };
  } finally {
    server.close();
    await once(server, "close");
  }
};

const platformOnly: CorsOptions = {
  platformOrigins: PLATFORM_ORIGINS,
  findAllowedOrigins: async () => null
};

/* ------------------------------------------------ Milestone 42: platform origins */

test("a platform origin is reflected, never '*'", async () => {
  const result = await probe("/api/reports", { origin: "http://localhost:3000" }, platformOnly);

  assert.equal(result.status, 200);
  assert.equal(result.headers.allowOrigin, "http://localhost:3000");
  assert.notEqual(result.headers.allowOrigin, "*");
  assert.equal(result.reachedRoute, true);
});

test("every allowed response carries the five exposed headers", async () => {
  // Without these the client cannot read the correlation id it is told to quote,
  // nor the rate-limit headers it is told to pace itself with.
  const result = await probe("/api/reports", { origin: "http://localhost:3000" }, platformOnly);

  assert.equal(
    result.headers.exposeHeaders,
    "X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After"
  );
});

test("credentials are never allowed — authentication is a Bearer token, not a cookie", async () => {
  const result = await probe("/api/reports", { origin: "http://localhost:3000" }, platformOnly);

  assert.equal(result.headers.allowCredentials, undefined);
});

test("Vary: Origin is set whether or not the origin is allowed", async () => {
  // A cache that missed this would serve one site's allowed response to another.
  for (const origin of ["http://localhost:3000", "https://attacker.example", undefined]) {
    const result = await probe("/api/reports", { origin }, platformOnly);

    assert.match(result.headers.vary ?? "", /Origin/, String(origin));
  }
});

test("an unknown origin gets no CORS header but the request is still served", async () => {
  // CORS is browser-enforced. Rejecting here would break every server-to-server
  // and curl caller while stopping nothing a browser was not already stopping.
  const result = await probe("/api/reports", { origin: "https://attacker.example" }, platformOnly);

  assert.equal(result.headers.allowOrigin, undefined);
  assert.equal(result.status, 200);
  assert.equal(result.reachedRoute, true);
});

test("a request with no Origin is untouched", async () => {
  const result = await probe("/api/reports", {}, platformOnly);

  assert.equal(result.headers.allowOrigin, undefined);
  assert.equal(result.reachedRoute, true);
});

/* ----------------------------------------------------------------- preflight */

test("an allowed preflight is answered 204 without reaching a route", async () => {
  const result = await probe(
    "/api/reports",
    { method: "OPTIONS", origin: "http://localhost:3000", requestMethod: "GET" },
    platformOnly
  );

  assert.equal(result.status, 204);
  assert.equal(result.reachedRoute, false, "a preflight must never reach a route");
  assert.equal(result.headers.allowOrigin, "http://localhost:3000");
  assert.equal(result.headers.allowHeaders, "Authorization, Content-Type, X-Request-Id");
  assert.match(result.headers.allowMethods ?? "", /POST/);
  assert.ok(Number(result.headers.maxAge) > 0, "Access-Control-Max-Age must be set");
});

test("a refused preflight is also 204, but carries no CORS headers", async () => {
  // It must not reach the rate limiter or the authenticator either: the browser
  // has not yet made the request it is asking about.
  const result = await probe(
    "/api/reports",
    { method: "OPTIONS", origin: "https://attacker.example", requestMethod: "POST" },
    platformOnly
  );

  assert.equal(result.status, 204);
  assert.equal(result.reachedRoute, false);
  assert.equal(result.headers.allowOrigin, undefined);
  assert.equal(result.headers.allowMethods, undefined);
});

test("a bare OPTIONS without Access-Control-Request-Method is not a preflight", async () => {
  const result = await probe("/api/reports", { method: "OPTIONS", origin: "http://localhost:3000" }, platformOnly);

  assert.equal(result.reachedRoute, true);
});

/* --------------------------------------------------- per-integration origins */

test("a widget origin is allowed when the integration registers it", async () => {
  const lookups: string[] = [];
  const result = await probe(
    WIDGET_PATH,
    { origin: "https://shop.customer.com" },
    {
      platformOrigins: PLATFORM_ORIGINS,
      findAllowedOrigins: async (applicationId) => {
        lookups.push(applicationId);
        return ["https://shop.customer.com"];
      }
    }
  );

  assert.equal(result.headers.allowOrigin, "https://shop.customer.com");
  assert.deepEqual(lookups, ["app-1"]);
});

test("an integration with an empty list permits no browser origin", async () => {
  const result = await probe(
    WIDGET_PATH,
    { origin: "https://shop.customer.com" },
    { platformOrigins: PLATFORM_ORIGINS, findAllowedOrigins: async () => [] }
  );

  assert.equal(result.headers.allowOrigin, undefined);
});

test("an unknown applicationId is refused rather than treated as unrestricted", async () => {
  const result = await probe(
    WIDGET_PATH,
    { origin: "https://shop.customer.com" },
    { platformOrigins: PLATFORM_ORIGINS, findAllowedOrigins: async () => null }
  );

  assert.equal(result.headers.allowOrigin, undefined);
});

test("one customer's registered origin does not unlock another application", async () => {
  const result = await probe(
    "/api/chat/applications/app-2/messages",
    { origin: "https://shop.customer.com" },
    {
      platformOrigins: PLATFORM_ORIGINS,
      findAllowedOrigins: async (applicationId) => (applicationId === "app-1" ? ["https://shop.customer.com"] : [])
    }
  );

  assert.equal(result.headers.allowOrigin, undefined);
});

test("a registered widget origin does not unlock the platform API surface", async () => {
  // The lookup is never even attempted outside the widget's route shape.
  let lookedUp = false;

  const result = await probe(
    "/api/access-control/roles",
    { origin: "https://shop.customer.com" },
    {
      platformOrigins: PLATFORM_ORIGINS,
      findAllowedOrigins: async () => {
        lookedUp = true;
        return ["https://shop.customer.com"];
      }
    }
  );

  assert.equal(result.headers.allowOrigin, undefined);
  assert.equal(lookedUp, false, "a non-widget path must not consult a customer's origin list");
});

test("a platform origin on a widget path skips the lookup entirely", async () => {
  let lookedUp = false;

  const result = await probe(
    WIDGET_PATH,
    { origin: "http://localhost:3001" },
    {
      platformOrigins: PLATFORM_ORIGINS,
      findAllowedOrigins: async () => {
        lookedUp = true;
        return [];
      }
    }
  );

  assert.equal(result.headers.allowOrigin, "http://localhost:3001");
  assert.equal(lookedUp, false, "demo-host must not cost a Firestore read per request");
});

test("a lookup failure refuses the origin instead of failing the request", async () => {
  // A Firestore outage must not turn every browser request into a 500.
  const result = await probe(
    WIDGET_PATH,
    { origin: "https://shop.customer.com" },
    {
      platformOrigins: PLATFORM_ORIGINS,
      findAllowedOrigins: async () => {
        throw new Error("firestore unavailable");
      }
    }
  );

  assert.equal(result.status, 200);
  assert.equal(result.reachedRoute, true);
  assert.equal(result.headers.allowOrigin, undefined);
});
