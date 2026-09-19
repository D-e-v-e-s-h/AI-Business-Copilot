import type { ServerResponse } from "node:http";

import { PLATFORM_ORIGINS, WIDGET_ORIGINS } from "./config";

/**
 * The frozen CORS/ORIGIN POLICY, mirrored from `backend/src/config/cors.ts` and
 * `backend/src/shared/middleware/cors.middleware.ts`.
 *
 * Mirrored rather than imported: `backend/` is deliberately not a member of this
 * pnpm workspace (see `pnpm-workspace.yaml`), it has its own package manager and
 * its own lockfile, and importing across that line would couple two toolchains
 * this repository keeps apart. What is copied is the *policy*, and every clause
 * below names the rule it reproduces.
 *
 * The point of reproducing it at all is that CORS is enforced by the **browser**,
 * not by the server: `widget-cors.spec.ts` asserts that a refused origin makes
 * Chromium withhold the response, which is only observable if the server answers
 * the way the real one does.
 */

/** `CORS_ALLOWED_METHODS`. */
const ALLOWED_METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"].join(", ");

/** `CORS_ALLOWED_REQUEST_HEADERS`. */
const ALLOWED_REQUEST_HEADERS = ["Authorization", "Content-Type", "X-Request-Id"].join(", ");

/** `CORS_EXPOSED_RESPONSE_HEADERS` — `X-Request-Id` among them, which is what lets the client read the echoed id. */
const EXPOSED_RESPONSE_HEADERS = [
  "X-Request-Id",
  "RateLimit-Limit",
  "RateLimit-Remaining",
  "RateLimit-Reset",
  "Retry-After"
].join(", ");

/** `CORS_MAX_AGE_SECONDS`. */
const MAX_AGE_SECONDS = 600;

/** `WIDGET_APPLICATION_PATH` — the one route shape whose origins come from an integration. */
const WIDGET_APPLICATION_PATH = /^\/api\/chat\/applications\/([^/]+)(?:\/|$)/;

const resolveWidgetApplicationId = (path: string): string | null => {
  const applicationId = WIDGET_APPLICATION_PATH.exec(path)?.[1];

  if (applicationId === undefined || applicationId === "") {
    return null;
  }

  return decodeURIComponent(applicationId);
};

/**
 * Exact serialized-origin matching, as `browser-origin.service.ts` does it.
 * `http://localhost:3101` and `http://127.0.0.1:3101` are different origins even
 * though they reach the same server — which is the whole mechanism behind the
 * CORS spec.
 */
const isOriginAllowed = (origin: string, allowed: readonly string[]): boolean => allowed.includes(origin);

export interface CorsDecision {
  /** True when the response may carry `Access-Control-Allow-Origin`. */
  allowed: boolean;
  isPreflight: boolean;
}

export const decideCors = (
  method: string,
  path: string,
  origin: string | undefined,
  accessControlRequestMethod: string | undefined
): CorsDecision => {
  const isPreflight = method === "OPTIONS" && accessControlRequestMethod !== undefined;

  if (origin === undefined) {
    return { allowed: false, isPreflight };
  }

  if (isOriginAllowed(origin, PLATFORM_ORIGINS)) {
    return { allowed: true, isPreflight };
  }

  const applicationId = resolveWidgetApplicationId(path);
  const widgetOrigins = applicationId === null ? undefined : WIDGET_ORIGINS[applicationId];

  return {
    allowed: widgetOrigins !== undefined && isOriginAllowed(origin, widgetOrigins),
    isPreflight
  };
};

/**
 * Writes the policy onto a response.
 *
 * `Vary: Origin` is set unconditionally — including for a request with no
 * `Origin` and for one whose origin is refused — because the answer genuinely
 * varies by origin and a cache that missed this would serve one site's allowed
 * response to another.
 *
 * A refused origin gets the ordinary response **without** the header, never a
 * rejection: CORS stops a page on another site from reading a response in a
 * logged-in user's browser, and refusing here would instead break every
 * server-to-server caller.
 */
export const applyCors = (response: ServerResponse, origin: string | undefined, decision: CorsDecision): void => {
  response.setHeader("Vary", "Origin");

  if (decision.allowed && origin !== undefined) {
    // The specific origin, never `*`, and no `Access-Control-Allow-Credentials`:
    // authentication is a Bearer token the host supplies per request.
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Expose-Headers", EXPOSED_RESPONSE_HEADERS);

    if (decision.isPreflight) {
      response.setHeader("Access-Control-Allow-Methods", ALLOWED_METHODS);
      response.setHeader("Access-Control-Allow-Headers", ALLOWED_REQUEST_HEADERS);
      response.setHeader("Access-Control-Max-Age", String(MAX_AGE_SECONDS));
    }
  }
};
