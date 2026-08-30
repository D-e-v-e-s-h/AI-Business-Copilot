import assert from "node:assert/strict";
import test from "node:test";

import { createLogger, resetLogger, type LogEntry } from "../src/config/logger.js";
import {
  createCrashHandler,
  createShutdownHandler,
  SHUTDOWN_DEADLINE_MS,
  type ClosableServer
} from "../src/shutdown.js";

/**
 * Milestone 33 — bounded graceful shutdown.
 *
 * `server.ts` was previously untestable: it binds a port at import time and
 * calls `process.exit` inside a callback. The routine now lives behind an
 * injectable seam — the same shape `SafeHttpsRequester` and `SleepFn` use — so
 * every branch below runs without a socket and without exiting the process.
 */

/** A server whose close callback fires only when the test says so. */
class FakeServer implements ClosableServer {
  public idleClosed = 0;

  public allClosed = 0;

  private pending?: (error?: Error) => void;

  public close(callback: (error?: Error) => void): this {
    this.pending = callback;

    return this;
  }

  public closeIdleConnections = (): void => {
    this.idleClosed += 1;
  };

  public closeAllConnections = (): void => {
    this.allClosed += 1;
  };

  /** Completes HTTP draining, as a real server would once connections end. */
  public finishClose(error?: Error): void {
    this.pending?.(error);
  }

  public get closeWasRequested(): boolean {
    return this.pending !== undefined;
  }
}

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

const withCapturedLogs = async (run: (entries: LogEntry[]) => Promise<void>): Promise<void> => {
  const entries: LogEntry[] = [];
  resetLogger(createLogger("debug", { sink: (entry) => entries.push(entry) }));

  try {
    await run(entries);
  } finally {
    resetLogger();
  }
};

test("the deadline is the approved ten seconds", () => {
  assert.equal(SHUTDOWN_DEADLINE_MS, 10_000);
});

test("a clean drain exits zero and cancels the deadline", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const exits: number[] = [];
    let stopped = false;

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [
        async () => {
          stopped = true;
        }
      ],
      deadlineMs: 50,
      exit: (code) => exits.push(code)
    });

    shutdown("SIGTERM");
    server.finishClose();
    await settle();

    assert.deepEqual(exits, [0]);
    assert.equal(stopped, true);
    assert.equal(server.allClosed, 0, "a clean drain must never force-close");

    // The timer must be cleared, or the process would linger and then exit 1
    // after a shutdown that already succeeded.
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.deepEqual(exits, [0], "the cancelled deadline must not fire afterwards");
    assert.ok(entries.some((entry) => entry.line.includes("Shutdown complete")));
  });
});

test("idle connections are closed immediately, before anything is awaited", async () => {
  await withCapturedLogs(async () => {
    const server = new FakeServer();
    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 5_000,
      exit: () => undefined
    });

    shutdown("SIGTERM");

    // Synchronously after the signal: an idle keep-alive is the commonest
    // reason `close` never fires, and waiting to release it would spend the
    // deadline on connections that have no work on them.
    assert.equal(server.idleClosed, 1);
  });
});

test("background workers stop even when HTTP draining never completes", async () => {
  await withCapturedLogs(async () => {
    const server = new FakeServer();
    let reportsStopped = false;
    let syncStopped = false;

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [
        async () => {
          reportsStopped = true;
        },
        async () => {
          syncStopped = true;
        }
      ],
      deadlineMs: 5_000,
      exit: () => undefined
    });

    shutdown("SIGTERM");
    await settle();

    // The defect this milestone closes: both stoppers used to live inside the
    // `server.close` callback, so a single hung request meant the queue workers
    // were never even asked to stop and kept claiming new jobs.
    assert.equal(server.closeWasRequested, true);
    assert.equal(reportsStopped, true);
    assert.equal(syncStopped, true);
  });
});

test("the deadline force-closes what is left and exits non-zero", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 30,
      exit: (code) => exits.push(code)
    });

    shutdown("SIGTERM");
    // `finishClose` is deliberately never called: this is the hung request.
    await new Promise((resolve) => setTimeout(resolve, 90));

    assert.deepEqual(exits, [1], "a forced shutdown must be visibly unclean");
    assert.equal(server.allClosed, 1);

    const forced = entries.find((entry) => entry.line.includes("Shutdown deadline exceeded"));
    assert.ok(forced, "a forced shutdown must be logged at error, not pass as a healthy drain");
    assert.equal(forced?.level, "error");
  });
});

test("a stopper that rejects is logged and does not change a clean exit code", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [
        async () => {
          throw new Error("redis gone");
        },
        async () => undefined
      ],
      deadlineMs: 5_000,
      exit: (code) => exits.push(code)
    });

    shutdown("SIGTERM");
    server.finishClose();
    await settle();

    // The process is going away regardless and BullMQ re-queues a job whose
    // lock expires, so a queue that will not close cleanly is a log line, not a
    // failed shutdown.
    assert.deepEqual(exits, [0]);
    assert.ok(entries.some((entry) => entry.line.includes("Failed to stop background jobs cleanly")));
  });
});

test("a server that fails to close exits non-zero", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 5_000,
      exit: (code) => exits.push(code)
    });

    shutdown("SIGTERM");
    server.finishClose(new Error("not listening"));
    await settle();

    assert.deepEqual(exits, [1]);
    assert.ok(entries.some((entry) => entry.line.includes("Failed to close server cleanly")));
  });
});

test("a second signal during shutdown is ignored rather than starting a second drain", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 5_000,
      exit: (code) => exits.push(code)
    });

    shutdown("SIGTERM");
    shutdown("SIGINT");
    server.finishClose();
    await settle();

    assert.equal(server.idleClosed, 1, "the drain must not restart");
    assert.deepEqual(exits, [0], "exit must happen once");
    assert.ok(entries.some((entry) => entry.line.includes("Shutdown already in progress")));
  });
});

test("a server without the connection-closing methods still shuts down", async () => {
  await withCapturedLogs(async () => {
    // Guards the optional calls: a bare `close`-only server must not throw.
    let pending: ((error?: Error) => void) | undefined;
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server: {
        close: (callback) => {
          pending = callback;
        }
      },
      stopBackgroundJobs: [],
      deadlineMs: 5_000,
      exit: (code) => exits.push(code)
    });

    shutdown("SIGTERM");
    pending?.();
    await settle();

    assert.deepEqual(exits, [0]);
  });
});

/* ------------------------------------------ Milestone 34 — crash safety (D1) */

test("a crash logs through the operational logger and drains like a signal", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const exits: number[] = [];
    let stopped = false;

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [
        async () => {
          stopped = true;
        }
      ],
      deadlineMs: 5_000,
      exit: (code) => exits.push(code)
    });

    createCrashHandler(shutdown)("uncaughtException", new Error("boom"));
    server.finishClose();
    await settle();

    // The whole point of D1: the crash takes the same bounded path a signal
    // does, rather than Node's default of exiting before any of it runs.
    assert.equal(server.idleClosed, 1);
    assert.equal(stopped, true);

    const fatal = entries.find((entry) => entry.line.includes("Fatal error; shutting down"));
    assert.ok(fatal);
    assert.equal(fatal?.level, "error");
    assert.ok(fatal?.line.includes("uncaughtException"));
    assert.ok(fatal?.line.includes("boom"));
  });
});

test("a crash exits non-zero even when the drain itself is clean", async () => {
  await withCapturedLogs(async () => {
    const server = new FakeServer();
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 5_000,
      exit: (code) => exits.push(code)
    });

    createCrashHandler(shutdown)("unhandledRejection", new Error("nope"));
    server.finishClose();
    await settle();

    // A clean drain would normally exit 0; a process that crashed must not
    // report success however tidily it shut down afterwards.
    assert.deepEqual(exits, [1]);
  });
});

test("a crash during an in-progress signal shutdown still forces exit 1", async () => {
  await withCapturedLogs(async () => {
    const server = new FakeServer();
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 5_000,
      exit: (code) => exits.push(code)
    });

    shutdown("SIGTERM");
    // The `started` guard refuses a second drain — but the exit-code floor is
    // sticky, which is the one thing a later call is allowed to change.
    createCrashHandler(shutdown)("uncaughtException", new Error("late"));
    server.finishClose();
    await settle();

    assert.equal(server.idleClosed, 1, "no second drain may start");
    assert.deepEqual(exits, [1]);
  });
});

test("a crash still respects the shutdown deadline rather than exiting at once", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const exits: number[] = [];

    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 30,
      exit: (code) => exits.push(code)
    });

    createCrashHandler(shutdown)("uncaughtException", new Error("hang"));
    assert.deepEqual(exits, [], "the crash must not exit before the drain is given its window");

    await new Promise((resolve) => setTimeout(resolve, 90));

    assert.deepEqual(exits, [1]);
    assert.equal(server.allClosed, 1);
    assert.ok(entries.some((entry) => entry.line.includes("Shutdown deadline exceeded")));
  });
});

test("a non-Error rejection reason is logged without throwing", async () => {
  await withCapturedLogs(async (entries) => {
    const server = new FakeServer();
    const shutdown = createShutdownHandler({
      server,
      stopBackgroundJobs: [],
      deadlineMs: 5_000,
      exit: () => undefined
    });

    // `unhandledRejection` carries a reason, which need not be an Error at all.
    assert.doesNotThrow(() => createCrashHandler(shutdown)("unhandledRejection", "a bare string"));

    const fatal = entries.find((entry) => entry.line.includes("Fatal error; shutting down"));
    assert.ok(fatal);
    assert.ok(fatal?.line.includes("a bare string"));
  });
});

test("the deadline default is unchanged by crash handling", () => {
  assert.equal(SHUTDOWN_DEADLINE_MS, 10_000);
});
