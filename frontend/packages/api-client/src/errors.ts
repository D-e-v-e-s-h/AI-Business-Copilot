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
