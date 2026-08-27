import type { ErrorRequestHandler, Request } from "express";

import { logger } from "../../config/logger.js";
import { AppError } from "../errors/app-error.js";
import { ERROR_CODES } from "../errors/error-codes.js";
import { routePatternOf } from "./logger.middleware.js";

/**
 * body-parser (used by express.json) rejects an unusable request body by
 * throwing its own error carrying a documented `type` discriminator — it never
 * reaches a route, so no Zod schema ever sees it. Left untranslated these fall
 * through to the 500 branch below, which reports a malformed client request as a
 * server fault and logs it as unexpected.
 *
 * These are all "invalid request data", so they map onto the frozen Chapter 9
 * contract exactly like a Zod failure does: 400 VALIDATION_ERROR, standard
 * envelope. `entity.too.large` is included deliberately — body-parser raises it
 * as 413, but 413 is not in the frozen status set, and an oversized body is
 * still the client sending data this API will not accept.
 */
const BODY_PARSER_ERROR_TYPES: ReadonlySet<string> = new Set([
  "entity.parse.failed",
  "entity.verify.failed",
  "entity.too.large",
  "request.aborted",
  "request.size.invalid",
  "parameters.too.many",
  "charset.unsupported",
  "encoding.unsupported"
]);

const asRequestBodyError = (error: unknown): AppError | null => {
  if (!(error instanceof Error)) {
    return null;
  }

  const { type } = error as { type?: unknown };

  if (typeof type !== "string" || !BODY_PARSER_ERROR_TYPES.has(type)) {
    return null;
  }

  // body-parser's own message is safe to expose (it sets `expose: true` for
  // these) but is phrased for a developer, so the client gets a stable message
  // and the specific cause travels in `fields` like any other validation error.
  return new AppError("Validation failed", 400, ERROR_CODES.VALIDATION_ERROR, { body: type });
};

/**
 * The identifiers every error line carries, so a log entry resolves to the
 * request that produced it and to the `X-Request-Id` the client was handed.
 *
 * Never the body, the query string, a header or `AppError.fields` — `fields`
 * echoes client input by construction, which is exactly what the Excalidraw's
 * "Never log" list excludes.
 */
const requestContext = (request: Request, status: number) => ({
  requestId: request.requestId,
  method: request.method,
  route: routePatternOf(request),
  status
});

/**
 * Statuses that are a *decision this backend made about the caller* rather than
 * an ordinary rejection, and are therefore worth a line of their own.
 *
 * 401 and 403 only (the frozen rule). A run of them is how credential probing
 * and a misconfigured role look from the outside, and neither is visible in the
 * completion log alone. 400/404/409 are the API working as designed and are
 * left to that one line.
 */
const WARN_STATUSES: ReadonlySet<number> = new Set([401, 403]);

export const errorMiddleware: ErrorRequestHandler = (error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const normalizedError = asRequestBodyError(error) ?? error;

  if (normalizedError instanceof AppError && normalizedError.isOperational) {
    const errorDetails: { code: string; fields?: Readonly<Record<string, string>> } = {
      code: normalizedError.code
    };

    if (normalizedError.fields) {
      errorDetails.fields = normalizedError.fields;
    }

    if (WARN_STATUSES.has(normalizedError.statusCode)) {
      logger.warn("Request rejected.", {
        ...requestContext(request, normalizedError.statusCode),
        code: normalizedError.code
      });
    }

    response.status(normalizedError.statusCode).json({
      success: false,
      message: normalizedError.message,
      error: errorDetails
    });
    return;
  }

  // Milestone 28. Before this, the line was the bare string below with the
  // error itself never passed — so every unexpected 500 the backend produced
  // recorded that one had happened and nothing whatsoever about where or why.
  //
  // The error is decomposed into `name`, `message` and `stack` rather than
  // handed over whole: the Excalidraw bans logging raw error objects and
  // permits exactly this structured form for unexpected 500s. `LogContext`
  // enforces it — an `Error` is not assignable to it.
  logger.error("Unexpected application error.", {
    ...requestContext(request, 500),
    errorName: normalizedError instanceof Error ? normalizedError.name : typeof normalizedError,
    errorMessage: normalizedError instanceof Error ? normalizedError.message : String(normalizedError),
    errorStack: normalizedError instanceof Error ? normalizedError.stack : undefined
  });

  response.status(500).json({
    success: false,
    message: "An unexpected error occurred.",
    error: {
      code: ERROR_CODES.INTERNAL_SERVER_ERROR
    }
  });
};
