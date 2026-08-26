/**
 * Report delivery is bounded by the same frozen error policy the rest of the
 * outbound stack uses (PROJECT_CONTEXT.md Chapter 8, drawn in the Excalidraw's
 * retry block): "429 / 500 / 502 / 503 / 504 → Retry", "Maximum retries → 2",
 * "Transport failures → Retry within the same maximum retry budget".
 *
 * These are declared separately from `ai/tools/domain/constants/tool-execution.constants.ts`
 * rather than imported from it, for two reasons. Delivery is a different
 * outbound surface with a different owner — Meta's Graph API, not the customer's
 * own API — so coupling the two would mean a change made for one silently
 * retunes the other. And the two lists genuinely differ: 404 stops a tool call
 * but is not in delivery's non-retryable set, because the approved Milestone 26
 * decision enumerates 400/401/403 exactly.
 */

/** One initial attempt plus at most this many retries: three calls at worst. */
export const MAX_REPORT_DELIVERY_RETRIES = 2;

export const RETRYABLE_REPORT_DELIVERY_STATUS_CODES = [429, 500, 502, 503, 504] as const;

/**
 * Caller/authorization faults. Retrying an identical request cannot change the
 * outcome: a rejected phone number, an expired token or a template that is not
 * approved will be rejected again one second later.
 */
export const NON_RETRYABLE_REPORT_DELIVERY_STATUS_CODES = [400, 401, 403] as const;

/**
 * Approximately one second before the first retry and two before the second —
 * the approved backoff. Indexed by the number of attempts already completed, so
 * the first retry (after one attempt) waits `[0]`.
 *
 * A backoff at all, where tool execution retries immediately: a report has
 * nobody waiting on it, and 429 is the single most likely retryable status from
 * a messaging API, where retrying instantly is the one thing guaranteed not to
 * help.
 */
export const REPORT_DELIVERY_RETRY_DELAYS_MS = [1_000, 2_000] as const;

/**
 * Longer than TOOL_EXECUTION_TIMEOUT_MS because one of the two calls uploads a
 * whole PDF rather than exchanging JSON.
 */
export const REPORT_DELIVERY_TIMEOUT_MS = 30_000;

/** Meta's documented maximum document size for WhatsApp media (100 MB). */
export const MAX_REPORT_DELIVERY_DOCUMENT_BYTES = 100 * 1024 * 1024;
