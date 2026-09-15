import type { ApiErrorCode, ApiErrorResponse } from "@copilot/types";

/**
 * Every failure a caller can see - a 4xx/5xx envelope, a timeout, a transport
 * failure, an unparseable body - arrives as this one type. A caller that has to
 * distinguish `TypeError` from a JSON envelope from an `AbortError` ends up
 * handling none of them.
 */
export class ApiError extends Error {
  /** Backend error code, or a client-side code for failures that never reached it. */
  readonly code: ApiErrorCode | (string & {});
  /** HTTP status, or `null` when the request never produced a response. */
  readonly status: number | null;
  /** Field-level messages, present on VALIDATION_ERROR only. */
  readonly fields: Record<string, string> | null;
  /** Correlation id echoed by the backend - quote it when reporting a failure. */
  readonly requestId: string | null;

  constructor(init: {
    message: string;
    code: ApiErrorCode | (string & {});
    status?: number | null;
    fields?: Record<string, string> | null;
    requestId?: string | null;
    cause?: unknown;
  }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "ApiError";
    this.code = init.code;
    this.status = init.status ?? null;
    this.fields = init.fields ?? null;
    this.requestId = init.requestId ?? null;
  }
}

/** Codes raised by this client for failures that never reached the backend. */
export const CLIENT_ERROR_CODES = {
  TIMEOUT: "CLIENT_TIMEOUT",
  ABORTED: "CLIENT_ABORTED",
  NETWORK: "CLIENT_NETWORK_ERROR",
  MALFORMED_RESPONSE: "CLIENT_MALFORMED_RESPONSE"
} as const;

const isErrorEnvelope = (value: unknown): value is ApiErrorResponse =>
  typeof value === "object" &&
  value !== null &&
  (value as { success?: unknown }).success === false &&
  typeof (value as { error?: unknown }).error === "object" &&
  (value as { error: unknown }).error !== null;

/**
 * Turns a non-2xx response into an `ApiError`. A backend envelope is used when
 * one is present; when it is not - a proxy's HTML 502, say - the status alone
 * is reported rather than a guessed code.
 */
export const toApiError = (status: number, body: unknown, requestId: string | null): ApiError => {
  if (isErrorEnvelope(body)) {
    return new ApiError({
      message: body.message,
      code: body.error.code,
      status,
      fields: body.error.fields ?? null,
      requestId
    });
  }

  return new ApiError({
    message: `Request failed with status ${status}.`,
    code: `HTTP_${status}`,
    status,
    requestId
  });
};

/**
 * The request components the backend's validation middleware prefixes its field
 * keys with. A Zod failure on the body's `applicationName` is reported as
 * `fields["body.applicationName"]`, not `fields["applicationName"]`, because one
 * request can fail validation in its body, its query and its params at once and
 * the three namespaces would otherwise collide.
 */
const REQUEST_COMPONENTS = ["body", "query", "params"] as const;

/**
 * Turns a backend `VALIDATION_ERROR` envelope into a lookup a form can index by
 * its own field names.
 *
 * Two things happen to each key. The component prefix is stripped, so
 * `body.applicationName` becomes `applicationName`. And a nested path is
 * recorded under both its full path *and* its first segment, so
 * `body.credentials.bearerToken` reaches a form that renders one error for the
 * whole credentials fieldset, while `body.allowedOrigins.2` reaches a single
 * `allowedOrigins` textarea holding all of them. A form that later wants the
 * precise field can still ask for `credentials.bearerToken`.
 *
 * First message wins per key, matching the backend's own reduce, so the most
 * specific failure reported for a field is the one shown.
 *
 * Anything that is not a validation failure yields an empty object, so a caller
 * can map unconditionally.
 */
export const toFieldErrors = (error: unknown): Record<string, string> => {
  if (!(error instanceof ApiError) || error.fields === null) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [key, message] of Object.entries(error.fields)) {
    const segments = key.split(".");
    const [first, ...rest] = segments;

    // A bare "body" key - which is how a malformed or oversized request body is
    // reported - has no path beyond the component and is kept as-is.
    const path =
      first !== undefined && rest.length > 0 && (REQUEST_COMPONENTS as readonly string[]).includes(first)
        ? rest
        : segments;

    const fullPath = path.join(".");

    if (result[fullPath] === undefined) {
      result[fullPath] = message;
    }

    const topLevel = path[0];

    if (topLevel !== undefined && result[topLevel] === undefined) {
      result[topLevel] = message;
    }
  }

  return result;
};
