/**
 * The OpenAI call budget — Milestone 33.
 *
 * Until this milestone `openai-client.ts` constructed the SDK with an API key
 * and nothing else, so both numbers below were whatever the vendor happened to
 * default to: a **ten-minute** per-attempt timeout and two retries. Neither was
 * recorded anywhere, neither was tested, and a minor SDK bump could have
 * changed the Copilot's entire retry behaviour silently.
 *
 * Every other outbound surface in this codebase already declares its own budget
 * — TOOL_EXECUTION_TIMEOUT_MS with MAX_TOOL_EXECUTION_RETRIES for the customer
 * API, REPORT_DELIVERY_TIMEOUT_MS with MAX_REPORT_DELIVERY_RETRIES for WhatsApp.
 * OpenAI was the one that did not, which is what this file fixes.
 *
 * Declared here rather than inline in `openai-client.ts` for the reason
 * `config/queue.ts` gives for the worker concurrency ceilings: that module
 * imports `config/env.ts`, which exits the process on invalid configuration, so
 * a constant living beside it could not be validated by a test.
 *
 * Neither value is an environment variable, deliberately. Both are architecture
 * — the same standing as the Milestone 29 rate limits and the Milestone 24
 * search tuning constants — and making a resource bound configurable invites a
 * deployment that quietly turns it off.
 */

/**
 * How long one OpenAI HTTP attempt may take.
 *
 * Thirty seconds matches REPORT_DELIVERY_TIMEOUT_MS, so the codebase keeps one
 * shape for "a generous outbound call", and it sits far above the p99 for a
 * non-streaming completion from the default model. It is safe to set this tight
 * precisely because MAX_PROMPT_PAYLOAD_BYTES now caps how large a prompt can
 * get: an unbounded prompt is what made a long timeout feel necessary.
 *
 * The number matters because a chat turn is up to seven sequential OpenAI
 * round-trips — intent analysis, the tool-search query embedding, tool
 * selection, parameter extraction, and response generation up to
 * 1 + MAX_RESPONSE_RETRIES times — each with its own retry budget. At the
 * former ten-minute default the arithmetic worst case ran to hours; it is now
 * roughly eleven minutes.
 *
 * Eleven minutes is still longer than any client should wait, and this
 * milestone does not pretend otherwise: Express still has no request deadline,
 * which is deferred by explicit decision to a later milestone. What this value
 * does is make the worst case finite and bounded by a number that is written
 * down.
 *
 * One layer below this needs no configuration. Node's global `fetch` enforces
 * its own header and body inactivity timeouts of roughly five minutes; because
 * 30 s is strictly tighter, the SDK's own abort always fires first and the two
 * layers cannot disagree. A longer timeout here would need `undici` as a
 * dependency to raise them, which Milestone 31 declined to add.
 */
export const OPENAI_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Retries per OpenAI call, so at most three attempts.
 *
 * The same bound Chapter 8 states ("MAX_RETRIES = 2. No infinite retry/graph
 * loops"), reached independently for this surface rather than imported from
 * `tool-execution.constants.ts` — the reasoning `report-delivery.constants.ts`
 * sets out applies here too: OpenAI is a different vendor with different
 * failure modes, and a change made for the customer API must not silently
 * retune the model calls.
 *
 * This equals the SDK's current default, so it changes no behaviour today. That
 * is the point: the value stops being an invisible vendor default and becomes a
 * decision this project owns, pinned by a test so a dependency bump cannot move
 * it without the suite saying so.
 *
 * The SDK retries connection failures and timeouts as well as 408/409/429/5xx,
 * so a stalled call consumes the full budget — which is why the timeout above
 * is chosen against three attempts, not one.
 */
export const OPENAI_MAX_RETRIES = 2;
