import type { RequestHandler } from "express";

import {
  CORS_ALLOWED_METHODS,
  CORS_ALLOWED_REQUEST_HEADERS,
  CORS_EXPOSED_RESPONSE_HEADERS,
  CORS_MAX_AGE_SECONDS,
  resolvePlatformOrigins,
  resolveWidgetApplicationId
} from "../../config/cors.js";
import { isOriginAllowed } from "../../modules/integrations/domain/services/browser-origin.service.js";

/**
 * CORS — Architecture_Design.excalidraw MIDDLEWARE ORDER (Milestone 42):
 *
 *   Request → Operational Logger → CORS → Pre-auth Rate Limit
 *           → JWT Authentication → Post-auth Rate Limit → Authorization
 *           → Validation → Controller
 *
 * The position is the whole point. A preflight is an `OPTIONS` carrying no JWT,
 * no body and no `Authorization` header: mounted after authentication it would
 * be answered with 401 and every browser request in the product would fail. It
 * still sits *after* the logger, so a preflight is correlatable like anything
 * else, and before the pre-auth rate limit, so a browser is never told "429" for
 * a request it only asked permission to send.
 *
 * What this middleware is not: an authorisation boundary. CORS is enforced by
 * the browser, and any non-browser client can send any `Origin` it likes or none
 * at all. It stops *one* thing — a page on another site reading a response in a
 * logged-in user's browser. The JWT still decides every request, and a
 * disallowed origin is therefore answered normally rather than rejected: the
 * browser withholds the response, and refusing it here would break every
 * server-to-server and curl caller instead.
 */

export type AllowedOriginsResolver = (applicationId: string) => Promise<string[] | null>;

export type CorsOptions = {
  platformOrigins?: readonly string[];
  findAllowedOrigins?: AllowedOriginsResolver;
};

const ALLOWED_METHODS_HEADER = CORS_ALLOWED_METHODS.join(", ");
const ALLOWED_REQUEST_HEADERS_HEADER = CORS_ALLOWED_REQUEST_HEADERS.join(", ");
const EXPOSED_RESPONSE_HEADERS_HEADER = CORS_EXPOSED_RESPONSE_HEADERS.join(", ");

export const corsMiddleware = (options: CorsOptions = {}): RequestHandler =>
  // Named, not anonymous: `app.routes.test.ts` asserts the middleware order on
  // the real app by handler name.
  async function corsMiddlewareHandler(request, response, next) {
    // Set unconditionally, including on requests carrying no Origin and on ones
    // whose origin is refused: the answer genuinely varies by origin, and a
    // cache that missed this would serve one site's allowed response to another.
    response.vary("Origin");

    const origin = request.get("Origin");
    const isPreflight = request.method === "OPTIONS" && request.get("Access-Control-Request-Method") !== undefined;

    if (origin === undefined) {
      // Server-to-server, curl, and the BullMQ workers' own HTTP calls. Nothing
      // to decide; a preflight without an Origin is malformed and falls through
      // to the router, which answers 404/401 as it would for any other path.
      next();
      return;
    }

    const platformOrigins = options.platformOrigins ?? resolvePlatformOrigins();
    let allowed = isOriginAllowed(origin, platformOrigins);

    if (!allowed) {
      // Only the widget's own route shape consults a customer's origin list, so
      // registering an origin cannot unlock the platform API surface.
      const applicationId = resolveWidgetApplicationId(request.path);

      if (applicationId !== null) {
        const findAllowedOrigins =
          options.findAllowedOrigins ??
          (await import("../../modules/integrations/index.js")).getFindAllowedOriginsForApplication();

        // A lookup failure must not take down the request path: the browser
        // simply does not get the header, exactly as for an unknown origin.
        const applicationOrigins = await findAllowedOrigins(applicationId).catch(() => null);

        allowed = applicationOrigins !== null && isOriginAllowed(origin, applicationOrigins);
      }
    }

    if (allowed) {
      // The specific origin, never "*": `*` cannot be narrowed later without
      // breaking every customer, and it would discard the per-integration
      // decision this middleware just made.
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Access-Control-Expose-Headers", EXPOSED_RESPONSE_HEADERS_HEADER);

      // No `Access-Control-Allow-Credentials`. Authentication is a Bearer token
      // the host application supplies per request; the Copilot sets no cookie
      // and reads none, so allowing credentials would widen the policy for a
      // mechanism nothing here uses.

      if (isPreflight) {
        response.setHeader("Access-Control-Allow-Methods", ALLOWED_METHODS_HEADER);
        response.setHeader("Access-Control-Allow-Headers", ALLOWED_REQUEST_HEADERS_HEADER);
        response.setHeader("Access-Control-Max-Age", String(CORS_MAX_AGE_SECONDS));
      }
    }

    if (isPreflight) {
      // Answered here either way, and deliberately 204 even when refused: a
      // preflight is a question about a request that has not been made, so it
      // must never reach a route, a rate limiter or the authenticator. A refused
      // preflight simply carries no CORS headers, which is what makes the
      // browser block the call it was asking about.
      response.status(204).end();
      return;
    }

    next();
  };
