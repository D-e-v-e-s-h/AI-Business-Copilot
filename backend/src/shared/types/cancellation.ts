/**
 * Cooperative cancellation, threaded through the chat turn — Milestone 37.
 *
 * The chat request deadline is a wall-clock bound on one turn, and a bound that
 * only stops *waiting* is not a bound: without a signal reaching the leaves, an
 * abandoned turn keeps its OpenAI calls and its outbound tool request running,
 * still spending the Chapter 8 retry budget and still holding a socket, for as
 * long as they were always going to take. So the deadline is expressed as an
 * `AbortSignal` and carried down every port between `SendChatMessageUseCase`
 * and the two things that actually block: the OpenAI SDK and
 * `safeHttpsRequest`.
 *
 * One shared type rather than an inline `{ signal?: AbortSignal }` per port, so
 * "this operation is cancellable" has a single definition and a reader can find
 * every participant by following it.
 *
 * **Optional everywhere, by design.** Every port that accepts this already had
 * callers that do not cancel — tool generation, the Swagger sync job, the
 * report pipeline — and none of them changes behaviour. An omitted signal is
 * exactly the pre-Milestone-37 path.
 */
export type CancellationOptions = {
  /** When aborted, the operation should stop as soon as it can and reject. */
  signal?: AbortSignal;
};
