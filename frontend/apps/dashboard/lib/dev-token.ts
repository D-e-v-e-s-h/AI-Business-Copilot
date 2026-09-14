import type { TokenProvider } from "@copilot/api-client";

/**
 * DEVELOPMENT FIXTURE — NOT AN AUTHENTICATION SYSTEM.
 *
 * AUTHENTICATION MODEL (Architecture_Design.excalidraw): the Copilot does not
 * provide login or signup. Authentication is owned by the customer's main
 * application, which issues the JWT. The dashboard "consumes externally
 * authenticated user context/token".
 *
 * How that token will reach the dashboard in production is **deferred**: it
 * depends on a main-application contract that does not exist yet, and guessing
 * at a transport, an endpoint, an issuer or an audience would be inventing
 * identity-provider behaviour. This file fills the gap for local work only, so
 * features can be built against a real request path before that contract lands.
 *
 * It contains no login form, no credential handling, no token storage and no
 * refresh. It reads one environment variable. Nothing here is production code,
 * and nothing here should grow into any.
 */

/**
 * `NEXT_PUBLIC_*` values are inlined at build time, so the full expression has
 * to be written out — it cannot be indexed dynamically.
 */
const devToken = process.env.NEXT_PUBLIC_DASHBOARD_DEV_TOKEN;

/**
 * Gated on the build mode as well as on the variable. A `NEXT_PUBLIC_` value is
 * baked into the client bundle and shipped to every visitor, so a stray
 * production build carrying this variable would publish a real token. Refusing
 * it in production means the only way to leak one is to set it *and* ignore the
 * fact that it does nothing.
 */
const isDevelopmentBuild = process.env.NODE_ENV !== "production";

/**
 * A `TokenProvider` when a development token is configured, `null` otherwise —
 * in which case the provider stays unconfigured and the first request throws
 * with a message naming the cause, rather than silently sending anonymous
 * traffic the backend answers 401.
 */
export const devTokenProvider: TokenProvider | null =
  isDevelopmentBuild && devToken !== undefined && devToken.trim() !== "" ? () => devToken : null;
