import { randomUUID } from "node:crypto";

import type { Request, RequestHandler } from "express";

import { logger as applicationLogger, type Logger } from "../../config/logger.js";

/**
 * Operational request logging — Architecture_Design.excalidraw, "Operational
 * Logger: Runs before authentication so every request, including 401/403/404
 * responses, receives a requestId and completion log" (Milestone 28).
 *
 * This is the first middleware in the frozen MIDDLEWARE ORDER —
 * `Request → Operational Logger → JWT Authentication Middleware → …` — and the
 * position is the whole point. A 401 never reaches a router, a 404 never
 * reaches a route, and a malformed body is rejected by `express.json` before
 * either: those are precisely the requests worth seeing, and a logger mounted
 * anywhere later would be blind to all three.
 *
 * It writes exactly one line per request, on `finish`. It never inspects a
 * body, a query string or a header beyond `X-Request-Id`, and it never fails a
 * request.
 */

/** Case-insensitive on the way in (Node lowercases), canonical on the way out. */
export const REQUEST_ID_HEADER = "X-Request-Id";

export const MAX_REQUEST_ID_LENGTH = 128;

/**
 * An inbound `X-Request-Id` is accepted only when it is a bounded, opaque
 * identifier: `[A-Za-z0-9_-]`, 1 to 128 characters.
 *
 * The header is attacker-controlled and ends up inside a JSON log line, so this
 * is a validation boundary and not a formality. The character class excludes
 * quotes, braces, newlines and control characters — the things that let a
 * crafted value forge a second log entry or break a downstream parser — and the
 * length bound stops one request writing an unbounded line. Anything failing
 * either test is not sanitised or truncated but *replaced*, because a mangled
 * id correlates nothing and a rejected one at least correlates this backend's
 * own view of the request.
 */
const REQUEST_ID_PATTERN = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_REQUEST_ID_LENGTH}}$`);

/**
 * The final request id: the caller's when it is valid and bounded, a fresh
 * UUID otherwise — including when the header is absent, empty, repeated
 * (Node hands back a comma-joined string, which the pattern rejects) or
 * malformed.
 */
export const resolveRequestId = (headerValue: string | undefined): string =>
  typeof headerValue === "string" && REQUEST_ID_PATTERN.test(headerValue) ? headerValue : randomUUID();

/*
 * Where a request went is logged as a **pattern**, never the raw URL (approved
 * decision D7). `/api/reports/:reportId` groups cleanly across requests and
 * carries no customer identifier; the raw URL carries both a resource id and a
 * query string, and the query string is on the Excalidraw's "Never log" list —
 * the activity-log filters alone would otherwise put `userId`, `from` and `to`
 * into logs on every listing.
 */

/** The route field when nothing about the request's destination is safe to log. */
export const UNKNOWN_ROUTE = "(unmatched)";

/**
 * A path prefix safe to log verbatim: one or two short, ordinary segments.
 *
 * Bounded and character-restricted for the same reason `REQUEST_ID_PATTERN` is
 * — this is client-controlled text on its way into a JSON log line, and a
 * request to an unknown path is exactly where hostile input arrives.
 */
const LOGGABLE_PREFIX = /^(?:\/[A-Za-z0-9._~-]{1,40}){1,2}$/;

/**
 * The first two path segments of a path — this application's mount depth, since
 * every router is mounted at `/api/<module>`. Deeper segments are dropped
 * because that is where resource ids live. The caller strips the query string
 * before this sees anything.
 */
const surfacePrefixOf = (path: string): string => {
  const prefix = path
    .split("/")
    .filter((segment) => segment !== "")
    .slice(0, 2)
    .map((segment) => `/${segment}`)
    .join("");

  return LOGGABLE_PREFIX.test(prefix) ? prefix : UNKNOWN_ROUTE;
};

/** One safe literal path segment of a mount point. */
const LOGGABLE_SEGMENT = /^[A-Za-z0-9._~-]{1,40}$/;

const segmentsOf = (path: string): string[] => path.split("/").filter((segment) => segment !== "");

/**
 * The mount point a matched route hangs off, recovered from the URL when
 * `request.baseUrl` is no longer available.
 *
 * Structural, not a guess: `route.path` is the portion of the path *below* the
 * mount, so dropping exactly that many trailing segments leaves the mount. Every
 * dynamic value lives inside `route.path` by definition, so what remains is
 * literal — `/api/reports` from `/api/reports/rep-1` and `/:reportId`. Each
 * remaining segment is still checked against the same bound the surface prefix
 * uses, and an unexpected one abandons the derivation rather than logging it.
 */
const deriveMount = (path: string, routePath: string): string | undefined => {
  const pathSegments = segmentsOf(path);
  const mountDepth = pathSegments.length - segmentsOf(routePath).length;

  // Express only matches a route whose pattern is a suffix of the path, so a
  // negative depth is impossible — but `slice(0, -n)` would quietly count from
  // the end and invent a mount, so it is rejected rather than trusted.
  if (mountDepth < 0) {
    return undefined;
  }

  const mountSegments = pathSegments.slice(0, mountDepth);

  if (!mountSegments.every((segment) => LOGGABLE_SEGMENT.test(segment))) {
    return undefined;
  }

  return mountSegments.map((segment) => `/${segment}`).join("");
};

const withoutTrailingSlash = (pattern: string): string =>
  pattern.length > 1 && pattern.endsWith("/") ? pattern.slice(0, -1) : pattern;

/**
 * Two cases, because Express gives us two different amounts of information:
 *
 *  - **A route matched.** The pattern is `baseUrl` + `route.path`, e.g.
 *    `/api/reports/:reportId`. `baseUrl` is authoritative while the response is
 *    written *inside* the router — but Express restores it to `""` as an error
 *    unwinds past the mount, and both `errorMiddleware` and the `finish`
 *    listener run after that. `route.path` survives, so the mount is derived
 *    from the URL instead; without that, every failure inside a mounted router
 *    would log a bare `/:reportId` with no idea which module it belonged to.
 *
 *  - **No route matched** — an unauthenticated request rejected by a router's
 *    `authenticateJwt`, a body-parser failure, or an unknown path. Nothing
 *    survives. `(unmatched)` alone would make every 401 line interchangeable,
 *    and 401 is the status the architecture singles out for its own `warn`, so
 *    a line that cannot say which surface was probed defeats the point of
 *    recording it. The bounded surface prefix recovers `/api/integrations` from
 *    `/api/integrations/int-1/not-a-real-action` without echoing the id or the
 *    invented tail.
 */
export const routePatternOf = (request: Request): string => {
  const path = (request.originalUrl ?? "").split("?")[0] ?? "";
  const routePath = request.route?.path;

  if (typeof routePath !== "string") {
    return surfacePrefixOf(path);
  }

  const mount = request.baseUrl !== "" ? request.baseUrl : deriveMount(path, routePath);

  return mount === undefined ? surfacePrefixOf(path) : withoutTrailingSlash(`${mount}${routePath}`);
};

declare global {
  namespace Express {
    interface Request {
      /** Set by `requestLogger`, the first middleware, so it is always present downstream. */
      requestId?: string;
    }
  }
}

export type RequestLoggerOptions = {
  logger?: Logger;
};

export const requestLogger = (options: RequestLoggerOptions = {}): RequestHandler => {
  const log = options.logger ?? applicationLogger;

  // Named rather than anonymous: Express records a layer under its handler's
  // name, so this is what identifies the first layer of the chain in a stack
  // trace, in a router dump, and in `app.routes.test.ts`'s ordering assertion.
  return function requestLoggerMiddleware(request, response, next) {
    const requestId = resolveRequestId(request.get(REQUEST_ID_HEADER));
    const startedAt = process.hrtime.bigint();

    request.requestId = requestId;

    // Set immediately rather than at `finish`: headers are gone by then, and
    // the id has to reach the client on *every* response — a 401 and a 500
    // included — since it is what a caller quotes when reporting a failure.
    response.setHeader(REQUEST_ID_HEADER, requestId);

    // `finish` fires once the response has been handed to the socket, which is
    // the only point at which the status, the matched route and the duration
    // are all known. A client that aborts mid-flight never reaches it and is
    // deliberately not logged twice by also listening on `close`.
    response.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

      // Identifiers only. `companyId`/`userId` appear when authentication has
      // populated `request.user` and are simply absent otherwise — the frozen
      // "companyId when authenticated / userId when authenticated" rule.
      //
      // Logged at `info` regardless of status: this line records that a request
      // completed, not that anything went wrong. What went wrong is
      // `error.middleware.ts`'s to report, at `warn` for 401/403 and `error`
      // for an unexpected 500, and duplicating that here would double-count
      // every failure.
      log.info("Request completed.", {
        requestId,
        method: request.method,
        route: routePatternOf(request),
        status: response.statusCode,
        durationMs: Math.round(durationMs),
        companyId: request.user?.companyId,
        userId: request.user?.userId
      });
    });

    next();
  };
};
