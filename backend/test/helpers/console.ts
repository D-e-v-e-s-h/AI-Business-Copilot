/**
 * Replaces `console.error` for the duration of a test and returns the restore
 * function.
 *
 * Several Milestone 24 paths are contractually "never rejects, log and carry
 * on" (`ToolVectorSearch`), so exercising them necessarily writes to
 * `console.error`. Existing tests do this save/restore inline; this collects
 * the same pattern in one place because the vector-search suites need it in
 * roughly a dozen tests, and because a missed restore leaks noise into every
 * test that runs afterwards.
 *
 * Pass a collector to assert on what was logged — the log-safety rule (M17)
 * requires identifiers and `error.message` only.
 */
export const silenceConsoleError = (collect?: (...args: unknown[]) => void): (() => void) => {
  const original = console.error;

  console.error = (...args: unknown[]) => collect?.(...args);

  return () => {
    console.error = original;
  };
};

/**
 * The same for `console.warn`, which Milestone 25 uses for the one outcome that
 * is unusual but not an error: a system event whose company has no resolvable
 * recipients.
 */
export const silenceConsoleWarn = (collect?: (...args: unknown[]) => void): (() => void) => {
  const original = console.warn;

  console.warn = (...args: unknown[]) => collect?.(...args);

  return () => {
    console.warn = original;
  };
};
