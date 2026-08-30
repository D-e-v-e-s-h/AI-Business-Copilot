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

/**
 * The largest Main Application API response one tool call will buffer —
 * Milestone 33.
 *
 * This is the highest-frequency outbound path of the three (chat is limited at
 * 20 requests per minute per user and 300 per company, against 10 and 5 for the
 * other two), so it is the one whose worst case is multiplied by the most
 * concurrency — hence a tighter ceiling than the Swagger download's.
 *
 * The number is a *memory* bound, not a prompt bound. It sits at roughly four
 * times the largest payload that could reach an OpenAI context anyway, so it
 * can never reject data the AI could actually have used; what governs
 * usefulness is MAX_PROMPT_PAYLOAD_BYTES in `infrastructure/llm`, which bounds
 * the same data again on its way into a prompt and can report that it did.
 * Two limits, two resources: bytes resident in this process, and tokens sent to
 * OpenAI.
 *
 * Generous enough for a report section pulling several thousand rows, which is
 * the largest legitimate shape this path carries.
 */
export const MAX_TOOL_EXECUTION_RESPONSE_BYTES = 2 * 1024 * 1024;
