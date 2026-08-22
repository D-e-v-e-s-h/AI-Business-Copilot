import {
  MAX_TOOL_EXECUTION_RETRIES,
  NON_RETRYABLE_STATUS_CODES,
  RETRYABLE_STATUS_CODES
} from "../constants/tool-execution.constants.js";

export const isRetryableStatus = (statusCode: number): boolean =>
  (RETRYABLE_STATUS_CODES as readonly number[]).includes(statusCode);

export const isStoppingStatus = (statusCode: number): boolean =>
  (NON_RETRYABLE_STATUS_CODES as readonly number[]).includes(statusCode);

/**
 * Chapter 8's frozen API error policy as a pure decision, kept out of the HTTP
 * adapter so it is testable without a socket and reusable by any future
 * executor implementation.
 *
 * `attemptsSoFar` counts completed attempts (1 after the initial call), so the
 * bound is `MAX_TOOL_EXECUTION_RETRIES` retries and never an infinite loop.
 *
 * A `null` statusCode means the request produced no HTTP response at all
 * (timeout, connection refused, DNS failure). This is a deliberate, explicitly
 * accepted extension of Chapter 8's policy, which enumerates HTTP status codes
 * only: a transport failure is the same class of transient failure as 503, so
 * it is retried rather than treated as a permanent stop. The extension changes
 * *which* failures are retryable, never the bound — transport retries consume
 * the same MAX_TOOL_EXECUTION_RETRIES = 2 budget, so the frozen maximum still
 * holds and no failure mode can loop indefinitely.
 */
export const shouldRetryToolExecution = (statusCode: number | null, attemptsSoFar: number): boolean => {
  if (attemptsSoFar > MAX_TOOL_EXECUTION_RETRIES) {
    return false;
  }

  return statusCode === null || isRetryableStatus(statusCode);
};
