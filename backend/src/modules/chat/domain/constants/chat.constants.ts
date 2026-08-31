/**
 * Chapter 8 "Conversation Memory": "Fetch recent/relevant conversation
 * messages". The architecture does not fix a number; 20 is the project's chosen
 * window — enough for a multi-turn business question, bounded so an old
 * conversation can never grow the prompt without limit.
 */
export const MAX_CONVERSATION_CONTEXT_MESSAGES = 20;

/**
 * Stored as the content of an AI message whose generation failed.
 *
 * Deliberately a fixed string rather than the underlying error: a message
 * document is read back by the client, and the same rule that keeps internal
 * tool/API detail out of a generated answer (Chapter 8 "Response Validation")
 * applies to what is written to Firestore.
 */
export const AI_MESSAGE_FAILURE_CONTENT = "The assistant was unable to generate a response to this message.";

/**
 * The wall-clock bound on one chat turn — Milestone 37.
 *
 * Until this milestone nothing bounded a turn at all. Node's `requestTimeout`
 * (300 s by default) bounds *receiving* a request, not producing a response, and
 * `server.timeout` has defaulted to 0 since Node 13 — so a turn ran until it
 * finished, and the Milestone 33 arithmetic puts that worst case near eleven
 * minutes: seven sequential OpenAI calls at 30 s x 3 attempts plus their
 * backoff, and a tool call at 10 s x 3.
 *
 * Sixty seconds. Two things fix it from below and above:
 *
 *  - It must exceed one whole OpenAI call budget (~91 s is the *worst* case, but
 *    a healthy call is well under a second), or every slow turn would die at the
 *    same node. Sixty seconds leaves room for the normal sequence of seven calls
 *    plus a tool round trip many times over.
 *  - It must be short enough that a client is not left holding a socket for
 *    minutes, and short enough that a stuck turn stops occupying the Chapter 8
 *    retry budget it is spending. The Milestone 29 rate limit bounds how many
 *    turns *arrive* (20/min/user); only this bounds how many are resident.
 *
 * Not an environment variable, on the Milestone 33 rule that a bound an operator
 * can turn off is not a bound — the same standing as the rate limits, the
 * outbound caps and the OpenAI budget.
 *
 * This is enforced with a real `AbortSignal`, not a `Promise.race`. A race
 * bounds how long the caller *waits*; it does not stop the OpenAI calls or the
 * outbound tool request, which would keep running, keep spending, and keep
 * holding a socket for the rest of their own budget. See
 * `shared/types/cancellation.ts`.
 */
export const CHAT_REQUEST_DEADLINE_MS = 60_000;
