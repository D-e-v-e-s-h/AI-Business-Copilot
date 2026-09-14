import { z } from "zod";

import { findOriginError } from "../modules/integrations/domain/services/browser-origin.service.js";

/**
 * CORS — Architecture_Design.excalidraw, "CORS/ORIGIN POLICY" (Milestone 42).
 *
 *   Platform origins:  ALLOWED_ORIGINS environment variable (dashboard, demo-host)
 *   Widget origins:    per integration, using allowedOrigins
 *   credentials:       false — Bearer-token authentication only
 *   Allowed request headers:   Authorization, Content-Type, X-Request-Id
 *   Exposed response headers:  X-Request-Id, RateLimit-Limit,
 *                              RateLimit-Remaining, RateLimit-Reset, Retry-After
 *   Access-Control-Max-Age is enabled to reduce repeated preflight requests.
 *
 * This module is the *policy*, free of Express — the `config/rate-limit.ts`
 * shape, and for the same reason: a policy exercisable only through a live HTTP
 * stack is one nobody tests exhaustively.
 *
 * The two origin sources split along the line the architecture draws. Platform
 * origins are a closed set the operator knows at deploy time. Widget origins are
 * an open set that only the customer knows, so they live on the customer's own
 * integration record rather than in a variable the operator would have to edit
 * every time a customer's site moves.
 */

/**
 * Exposed as an environment variable, unlike the rate limits, because the
 * correct value is deployment-specific: it is a list of the deployment's own
 * frontend origins, not an architectural constant.
 */
export const ALLOWED_ORIGINS_VARIABLE = "ALLOWED_ORIGINS";

export const CORS_ALLOWED_METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"] as const;

export const CORS_ALLOWED_REQUEST_HEADERS = ["Authorization", "Content-Type", "X-Request-Id"] as const;

export const CORS_EXPOSED_RESPONSE_HEADERS = [
  "X-Request-Id",
  "RateLimit-Limit",
  "RateLimit-Remaining",
  "RateLimit-Reset",
  "Retry-After"
] as const;

/**
 * Ten minutes. Chrome caps preflight caching at 7200 seconds and ignores
 * anything larger, so a bigger number would only misrepresent the policy. The
 * point of caching here is narrower than usual: a widget preflight costs one
 * cross-tenant Firestore read, and without a cache every chat turn from a
 * browser would pay for two round trips instead of one.
 */
export const CORS_MAX_AGE_SECONDS = 600;

/** The route shape whose origins come from an integration rather than the env. */
const WIDGET_APPLICATION_PATH = /^\/api\/chat\/applications\/([^/]+)(?:\/|$)/;

/**
 * Extracts the applicationId from a widget-facing path, or `null` when the path
 * is not one. Anything outside this shape is platform surface and is never
 * checked against a customer's origin list — an integration's allowed origin
 * must not unlock `/api/access-control`.
 */
export const resolveWidgetApplicationId = (path: string): string | null => {
  const match = WIDGET_APPLICATION_PATH.exec(path);
  const applicationId = match?.[1];

  if (applicationId === undefined || applicationId === "") {
    return null;
  }

  return decodeURIComponent(applicationId);
};

/**
 * Comma-separated, because that is how a shell-supplied list is conventionally
 * written. Each entry is held to the same serialized-origin rule as a stored
 * `allowedOrigins` value: a trailing slash here would silently match nothing.
 */
export const allowedOriginsSchema = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "")
  )
  .superRefine((origins, ctx) => {
    for (const origin of origins) {
      const error = findOriginError(origin);

      if (error) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${ALLOWED_ORIGINS_VARIABLE}: ${origin} — ${error}` });
      }
    }
  });

/**
 * Read from `process.env` rather than through `config/env.ts`, which exits the
 * process on invalid configuration: `app.ts` is imported by tests that never
 * load an environment. `config/env.ts` still declares the variable, so an
 * unusable value fails a real startup by name — the `TRUST_PROXY` arrangement.
 *
 * Unset means an empty list, which is the closed default: no browser origin is
 * a platform origin until one is named. A deployment that forgets the variable
 * gets a dashboard that cannot reach its API, which is visible immediately —
 * rather than an API any site can call, which is not visible at all.
 */
export const resolvePlatformOrigins = (): string[] => {
  const result = allowedOriginsSchema.safeParse(process.env[ALLOWED_ORIGINS_VARIABLE]);

  return result.success ? result.data : [];
};
