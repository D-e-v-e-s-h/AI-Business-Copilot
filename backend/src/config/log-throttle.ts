/**
 * Repeat suppression for high-frequency log lines — Milestone 39.
 *
 * A Redis outage makes BullMQ emit a connection error on every reconnect
 * attempt, which with the Milestone 36 backoff is several per second per queue
 * and never stops. Routing those through the Milestone 28 logger fixes their
 * *shape* — they become JSON Lines instead of raw stack dumps — but not their
 * volume, and a correctly-formatted flood is still a flood: it buries every
 * other line, and it is unbounded for as long as the outage lasts.
 *
 * So repeats are throttled rather than dropped. The rules are deliberately the
 * smallest set that keeps an outage legible:
 *
 *  - **The first occurrence of a message logs immediately.** An operator must
 *    learn about a failure when it starts, not a minute later.
 *  - **Identical repeats are suppressed for a window**, and counted.
 *  - **The count travels with the next line that does log**, so suppression is
 *    never silent — `suppressedCount` says exactly how much was withheld.
 *  - **A different message logs immediately.** Errors changing is signal: it is
 *    how "connection refused" turning into "connection is closed" — or into
 *    something entirely new — stays visible during an outage.
 *
 * Nothing here intercepts `console.error` or touches a global. It is a pure
 * decision function over a key, and the caller does the logging, so it can
 * never hide a line it was not given.
 *
 * No dependency: a `Map`, a clock and an integer.
 */

/** What the caller should do with this occurrence. */
export type ThrottleDecision = {
  /** Whether to emit a line at all. */
  log: boolean;
  /**
   * Occurrences withheld since this key last logged. Zero on a first
   * occurrence; the caller attaches it to the line when it is not.
   */
  suppressed: number;
};

/**
 * How long identical repeats are held.
 *
 * Sixty seconds, matching `RATE_LIMIT_WINDOW_SECONDS` so the codebase keeps one
 * idea of "a short operational window". Long enough that a multi-hour outage
 * costs a handful of lines per queue rather than tens of thousands; short
 * enough that an operator watching a log sees the failure re-assert itself and
 * does not mistake silence for recovery.
 */
export const DEFAULT_LOG_THROTTLE_WINDOW_MS = 60_000;

/**
 * The most distinct keys tracked at once.
 *
 * A bound, because the keys are derived from error messages and an unbounded
 * `Map` keyed on them is exactly the leak this milestone is meant to close —
 * a peer producing a fresh message each time would otherwise grow it forever.
 * Past the cap the oldest entry is evicted, which at worst re-logs a key that
 * would have been suppressed. Over-logging is the safe direction to fail.
 */
export const MAX_TRACKED_LOG_KEYS = 64;

export type LogThrottleOptions = {
  windowMs?: number;
  /** Injectable clock, so the window is testable without waiting a minute. */
  now?: () => number;
};

export type LogThrottle = {
  /** Records an occurrence of `key` and says whether it should be logged. */
  decide(key: string): ThrottleDecision;
  /** Forgets everything. For tests, and for a caller that knows state changed. */
  reset(): void;
};

export const createLogThrottle = (options: LogThrottleOptions = {}): LogThrottle => {
  const windowMs = options.windowMs ?? DEFAULT_LOG_THROTTLE_WINDOW_MS;
  const now = options.now ?? Date.now;

  /** key -> when it last logged, and how many occurrences since. */
  const entries = new Map<string, { loggedAt: number; suppressed: number }>();

  return {
    decide(key: string): ThrottleDecision {
      const at = now();
      const existing = entries.get(key);

      if (!existing) {
        // Insertion order is the eviction order, so the oldest key goes first.
        if (entries.size >= MAX_TRACKED_LOG_KEYS) {
          const oldest = entries.keys().next();

          if (!oldest.done) {
            entries.delete(oldest.value);
          }
        }

        entries.set(key, { loggedAt: at, suppressed: 0 });

        return { log: true, suppressed: 0 };
      }

      if (at - existing.loggedAt < windowMs) {
        existing.suppressed += 1;

        return { log: false, suppressed: 0 };
      }

      const suppressed = existing.suppressed;

      existing.loggedAt = at;
      existing.suppressed = 0;

      return { log: true, suppressed };
    },

    reset(): void {
      entries.clear();
    }
  };
};
