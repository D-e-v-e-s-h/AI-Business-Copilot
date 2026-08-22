/**
 * PROJECT_CONTEXT.md Chapter 8 (frozen): "MAX_RETRIES = 2. No infinite
 * retry/graph loops." Counts retries, so a tool call is attempted at most
 * 1 + MAX_TOOL_EXECUTION_RETRIES = 3 times.
 */
export const MAX_TOOL_EXECUTION_RETRIES = 2;

/**
 * Chapter 8 "API Error Handling": "400 / 401 / 403 / 404: stop and return
 * appropriate error." These are caller/authorization faults — retrying an
 * identical request cannot change the outcome.
 */
export const NON_RETRYABLE_STATUS_CODES = [400, 401, 403, 404] as const;

/**
 * Chapter 8 "API Error Handling": "429 / 500 / 502 / 503 / 504: retry when
 * appropriate."
 */
export const RETRYABLE_STATUS_CODES = [429, 500, 502, 503, 504] as const;

export const TOOL_EXECUTION_TIMEOUT_MS = 10_000;
