/**
 * The host's diagnostics channel, and the one place its rules live.
 *
 * Moved here unchanged in Milestone 58, from `use-widget-chat.ts` where
 * Milestone 56 wrote it. It had one caller then — the single `catch` on the send
 * path — and has two now: that catch, and the React root's error callbacks in
 * `bootstrap/mount.tsx`. A render failure and a failed chat turn are the same
 * kind of event as far as the host is concerned, and the guarantees below must
 * not be re-derived per call site.
 */

/** The host's optional diagnostics hook, as `ResolvedWidgetConfig` carries it. */
export type WidgetErrorReporter = (error: unknown) => void;

/**
 * Hands the **original** error to the host's `onError`, if it supplied one.
 *
 * This is the boundary the architecture's error-handling note describes: the
 * raw error is still intact here, and the safe sentence the user reads is
 * produced separately — by `describeError` on the chat path, by the error
 * boundary's fallback on the render path. Passing the described message instead
 * would defeat the point: the host would get the sanitised string and lose the
 * cause it needs to debug with.
 *
 * A callback that throws is swallowed. It belongs to the customer's page, it
 * runs while something has already failed, and a broken logger must not turn a
 * handled failure into an unhandled error in somebody else's application — nor
 * replace the message the user was about to read. Nothing is written to the
 * console: the widget runs inside a page it does not own, and `onError` exists
 * precisely so that the host decides where diagnostics go.
 *
 * It is deliberately **stateless**. It does not remember what it has already
 * reported, so it cannot decide that a second report of the same error is a
 * duplicate — see `bootstrap/mount.tsx` for why that judgement is not this
 * function's to make.
 */
export const reportToHost = (onError: WidgetErrorReporter | null | undefined, error: unknown): void => {
  if (typeof onError !== "function") {
    return;
  }

  try {
    onError(error);
  } catch {
    /* the host's diagnostics failing is not the user's problem */
  }
};
