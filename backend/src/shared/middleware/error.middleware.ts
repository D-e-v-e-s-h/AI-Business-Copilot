import type { ErrorRequestHandler } from "express";

import { AppError } from "../errors/app-error.js";
import { ERROR_CODES } from "../errors/error-codes.js";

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

export const errorMiddleware: ErrorRequestHandler = (error, _request, response, next) => {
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

    response.status(normalizedError.statusCode).json({
      success: false,
      message: normalizedError.message,
      error: errorDetails
    });
    return;
  }

  console.error("Unexpected application error.");

  response.status(500).json({
    success: false,
    message: "An unexpected error occurred.",
    error: {
      code: ERROR_CODES.INTERNAL_SERVER_ERROR
    }
  });
};
