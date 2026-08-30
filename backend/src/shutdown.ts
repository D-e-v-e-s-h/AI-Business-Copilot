import { logger, toErrorMessage } from "./config/logger.js";

/**
 * Bounded graceful shutdown — Milestone 33.
 *
 * Until this milestone `server.ts` called `server.close(callback)` and did
 * everything else inside that callback. `close` stops accepting new
 * connections but fires its callback only once every in-flight connection has
 * ended — and an idle keep-alive connection counts. So a single hung request,
 * or simply an idle browser tab, meant the callback never ran, which meant the
 * BullMQ workers were never even *asked* to stop: they kept polling Redis and
 * kept claiming new jobs while the platform believed the instance was draining,
 * until the supervisor's grace period expired and SIGKILL arrived mid-job.
 *
 * Three changes, in the order they matter:
 *
 *  1. **Background workers stop in parallel with HTTP draining**, not behind
 *     it. Nothing about stopping a queue worker requires the HTTP server to be
 *     finished, and making one wait on the other is what turned a slow request
 *     into a worker that never stopped.
 *  2. **Idle connections are closed immediately.** They are holding a socket
 *     and nothing else; closing them is what makes a short deadline realistic
 *     rather than optimistic.
 *  3. **A deadline.** Past it the remaining connections are closed by force and
 *     the process exits non-zero, so shutdown always terminates.
 *
 * The deadline deliberately does not try to outlast in-flight AI work. A chat
 * turn can legitimately run for minutes (see `config/openai.ts`), and waiting
 * for one is not a graceful shutdown, it is a stuck deploy. Two properties make
 * cutting it safe: a report job is idempotent by architecture — `reportId` is a
 * pure function of the report settings and the report date, so a re-run
 * converges — and BullMQ re-queues a job whose lock expires. A cut chat turn
 * loses the AI reply, which is exactly what today's unconditional SIGKILL
 * already does; the difference is that it is now bounded and logged rather than
 * arbitrary.
 */

/**
 * How long shutdown may take before the process exits regardless.
 *
 * Ten seconds is far more than the graceful path needs once idle connections
 * are closed: a request that is not waiting on an external call finishes in
 * milliseconds, and both queue workers close as fast as their current job
 * allows. It is chosen to fit inside a supervisor's termination grace period
 * rather than to accommodate the slowest possible request.
 *
 * This creates a deployment requirement, and the repository deliberately does
 * not guess at how it is met: no container, orchestrator or process-supervisor
 * configuration is defined anywhere in this project. Whatever platform
 * eventually runs this must allow more than ten seconds between SIGTERM and
 * SIGKILL, or the deadline is pre-empted and shutdown reverts to being cut off
 * mid-flight. See the Deployment section of the README.
 */
export const SHUTDOWN_DEADLINE_MS = 10_000;

/**
 * The part of `http.Server` this needs, so the routine can be driven by a test
 * double without binding a port. `closeIdleConnections` and
 * `closeAllConnections` are optional only so a double may omit them.
 */
export type ClosableServer = {
  close(callback: (error?: Error) => void): unknown;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
};

export type ShutdownOptions = {
  server: ClosableServer;
  /** Background stoppers, started immediately and never awaited by HTTP draining. */
  stopBackgroundJobs: readonly (() => Promise<unknown>)[];
  deadlineMs?: number;
  exit: (code: number) => void;
};

/**
 * Builds the signal handler. Returns a function rather than registering one, so
 * the routine is testable and `server.ts` stays wiring.
 *
 * The handler is idempotent: a second signal during shutdown is logged and
 * ignored rather than starting a second drain.
 */
export const createShutdownHandler = (options: ShutdownOptions): ((signal: string) => void) => {
  const deadlineMs = options.deadlineMs ?? SHUTDOWN_DEADLINE_MS;
  let started = false;
  let finished = false;

  return (signal: string): void => {
    if (started) {
      logger.warn("Shutdown already in progress; ignoring signal.", { signal });

      return;
    }

    started = true;
    logger.info("Shutdown signal received.", { signal, deadlineMs });

    let httpError: Error | undefined;

    const finish = (code: number): void => {
      if (finished) {
        return;
      }

      finished = true;
      clearTimeout(deadline);
      options.exit(code);
    };

    const deadline = setTimeout(() => {
      // Whatever is still connected is not going to finish in time. Cut it
      // rather than letting the supervisor's SIGKILL decide, and exit non-zero
      // so a deployment that always lands here is visible instead of looking
      // like a healthy drain.
      logger.error("Shutdown deadline exceeded; closing remaining connections.", { signal, deadlineMs });
      options.server.closeAllConnections?.();
      finish(1);
    }, deadlineMs);

    // Never let the deadline itself be the reason the process stays alive.
    deadline.unref?.();

    // Frees every connection that is merely being held open between requests.
    // Without this the deadline would routinely fire on idle keep-alives while
    // there was no actual work left to drain.
    options.server.closeIdleConnections?.();

    const jobsStopped = Promise.allSettled(options.stopBackgroundJobs.map(async (stop) => stop())).then((results) => {
      for (const result of results) {
        if (result.status === "rejected") {
          // A queue that cannot be closed cleanly does not change the exit
          // code: the process is going away regardless, and an interrupted job
          // is re-queued when its lock expires.
          logger.error("Failed to stop background jobs cleanly.", {
            errorMessage: toErrorMessage(result.reason)
          });
        }
      }
    });

    const httpClosed = new Promise<void>((resolve) => {
      options.server.close((error) => {
        httpError = error;
        resolve();
      });
    });

    void Promise.all([httpClosed, jobsStopped]).then(() => {
      if (httpError) {
        logger.error("Failed to close server cleanly.", { errorMessage: toErrorMessage(httpError) });
        finish(1);

        return;
      }

      logger.info("Shutdown complete.", { signal });
      finish(0);
    });
  };
};
