import assert from "node:assert/strict";
import test from "node:test";

import {
  createLogger,
  getLogger,
  LOG_LEVELS,
  logLevelSchema,
  resetLogger,
  resolveLogLevel,
  STREAM_FOR_LEVEL,
  toErrorMessage,
  type LogEntry,
  type LogLevel,
  type LogSink
} from "../src/config/logger.js";

/**
 * Milestone 28 — `config/logger.ts`.
 *
 * Architecture_Design.excalidraw "📘 Operational Logging": JSON Lines, four
 * levels defaulting to `info` through an optional `LOG_LEVEL`, stdout/stderr
 * only, identifiers only.
 *
 * Every test drives the pure `createLogger` over a collecting sink, so nothing
 * here touches `process.env`, `console`, or the memoised application logger
 * except the two tests that say so.
 */

type Captured = LogEntry;

const collectingSink = (captured: Captured[]): LogSink => (entry) => {
  captured.push(entry);
};

const parsed = (captured: Captured[]) => captured.map((entry) => JSON.parse(entry.line) as Record<string, unknown>);

/* ------------------------------------------------------------------ levels */

test("the four frozen levels are exactly error, warn, info and debug", () => {
  assert.deepEqual([...LOG_LEVELS], ["error", "warn", "info", "debug"]);
});

test("LOG_LEVEL defaults to info when unset", () => {
  assert.equal(logLevelSchema.parse(undefined), "info");
});

test("LOG_LEVEL accepts each frozen level and rejects anything else", () => {
  for (const level of LOG_LEVELS) {
    assert.equal(logLevelSchema.parse(level), level);
  }

  for (const invalid of ["INFO", "verbose", "trace", "silent", "", "warning"]) {
    assert.equal(logLevelSchema.safeParse(invalid).success, false, `${invalid} should not be a valid LOG_LEVEL`);
  }
});

test("a level emits itself and everything more severe, and nothing less severe", () => {
  const expected: Record<LogLevel, LogLevel[]> = {
    error: ["error"],
    warn: ["error", "warn"],
    info: ["error", "warn", "info"],
    debug: ["error", "warn", "info", "debug"]
  };

  for (const configured of LOG_LEVELS) {
    const captured: Captured[] = [];
    const logger = createLogger(configured, { sink: collectingSink(captured) });

    logger.error("e");
    logger.warn("w");
    logger.info("i");
    logger.debug("d");

    assert.deepEqual(
      parsed(captured).map((entry) => entry.severity),
      expected[configured],
      `LOG_LEVEL=${configured} emitted the wrong set of levels`
    );
  }
});

test("the default level keeps debug out of the log", () => {
  const captured: Captured[] = [];
  const logger = createLogger(logLevelSchema.parse(undefined), { sink: collectingSink(captured) });

  logger.debug("should not appear", { requestId: "r1" });

  assert.equal(captured.length, 0);
});

/* ------------------------------------------------------- stdout vs stderr */

test("error and warn go to stderr; info and debug go to stdout — and nowhere else", () => {
  assert.deepEqual(STREAM_FOR_LEVEL, { error: "stderr", warn: "stderr", info: "stdout", debug: "stdout" });

  const captured: Captured[] = [];
  const logger = createLogger("debug", { sink: collectingSink(captured) });

  logger.error("e");
  logger.warn("w");
  logger.info("i");
  logger.debug("d");

  assert.deepEqual(
    captured.map((entry) => entry.stream),
    ["stderr", "stderr", "stdout", "stdout"]
  );
});

/* --------------------------------------------------------------- JSON Lines */

test("every entry is a single line of parseable JSON", () => {
  const captured: Captured[] = [];
  const logger = createLogger("debug", { sink: collectingSink(captured) });

  logger.error("Something with\nembedded newlines\tand \"quotes\".", {
    requestId: "r1",
    errorStack: "Error: boom\n    at one\n    at two"
  });

  assert.equal(captured.length, 1);
  const line = captured[0]!.line;

  // JSON Lines: a multi-line stack must not become multiple log records.
  assert.equal(line.includes("\n"), false, "a log entry must occupy exactly one line");
  assert.doesNotThrow(() => JSON.parse(line));
  assert.equal((JSON.parse(line) as { errorStack: string }).errorStack.includes("\n"), true);
});

test("an entry carries severity, message and an ISO-8601 timestamp", () => {
  const captured: Captured[] = [];
  const logger = createLogger("info", { sink: collectingSink(captured) });

  logger.info("Request completed.");

  const [entry] = parsed(captured);
  assert.equal(entry!.severity, "info");
  assert.equal(entry!.message, "Request completed.");
  assert.match(entry!.timestamp as string, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test("context identifiers are merged in as top-level fields", () => {
  const captured: Captured[] = [];
  const logger = createLogger("info", { sink: collectingSink(captured) });

  logger.info("Request completed.", {
    requestId: "req-1",
    method: "GET",
    route: "/api/reports/:reportId",
    status: 200,
    durationMs: 12,
    companyId: "company-1",
    userId: "user-1"
  });

  assert.deepEqual(parsed(captured)[0], {
    requestId: "req-1",
    method: "GET",
    route: "/api/reports/:reportId",
    status: 200,
    durationMs: 12,
    companyId: "company-1",
    userId: "user-1",
    severity: "info",
    message: "Request completed.",
    timestamp: (parsed(captured)[0] as { timestamp: string }).timestamp
  });
});

test("undefined context values are dropped rather than logged as null", () => {
  const captured: Captured[] = [];
  const logger = createLogger("info", { sink: collectingSink(captured) });

  // The unauthenticated request shape: no companyId, no userId.
  logger.info("Request completed.", { requestId: "r1", companyId: undefined, userId: undefined });

  const [entry] = parsed(captured);
  assert.equal("companyId" in entry!, false);
  assert.equal("userId" in entry!, false);
  assert.equal(entry!.requestId, "r1");
});

test("context cannot forge severity, message or timestamp", () => {
  const captured: Captured[] = [];
  const logger = createLogger("info", { sink: collectingSink(captured) });

  logger.warn("real message", {
    severity: "info",
    message: "forged",
    timestamp: "1999-01-01T00:00:00.000Z",
    requestId: "r1"
  });

  const [entry] = parsed(captured);
  assert.equal(entry!.severity, "warn");
  assert.equal(entry!.message, "real message");
  assert.notEqual(entry!.timestamp, "1999-01-01T00:00:00.000Z");
  assert.equal(entry!.requestId, "r1");
});

/* ------------------------------------------------------------ never throws */

test("a sink that throws never propagates to the caller", () => {
  const logger = createLogger("info", {
    sink: () => {
      throw new Error("stream closed");
    }
  });

  // Logging must never be load-bearing: the RecordActivityUseCase precedent.
  assert.doesNotThrow(() => logger.error("boom", { requestId: "r1" }));
  assert.doesNotThrow(() => logger.info("fine", { requestId: "r1" }));
});

test("a context value that cannot be serialized degrades to a parseable line", () => {
  const captured: Captured[] = [];
  const logger = createLogger("info", { sink: collectingSink(captured) });

  const hostile = {
    toJSON() {
      throw new Error("nope");
    }
  };

  assert.doesNotThrow(() =>
    // Reaches the runtime guard only through a cast — the type below is exactly
    // what stops this at compile time in real code.
    logger.info("still logged", { requestId: "r1", broken: hostile as unknown as string })
  );

  const [entry] = parsed(captured);
  assert.equal(entry!.severity, "info");
  assert.equal(entry!.message, "still logged");
  assert.equal(entry!.contextSerializable, false);
});

/* -------------------------------------------------------- error extraction */

test("toErrorMessage takes the message off an Error and stringifies anything else", () => {
  assert.equal(toErrorMessage(new Error("Firestore unavailable")), "Firestore unavailable");
  assert.equal(toErrorMessage("plain string"), "plain string");
  assert.equal(toErrorMessage(42), "42");
  assert.equal(toErrorMessage(undefined), "undefined");
});

test("toErrorMessage never returns the stack or the object itself", () => {
  const error = new Error("boom");
  const message = toErrorMessage(error);

  assert.equal(message, "boom");
  assert.equal(message.includes("at "), false, "a stack must not ride along on the message");
});

/* ----------------------------------------------------- environment reading */

test("resolveLogLevel reads LOG_LEVEL and falls back to info on anything unusable", () => {
  assert.equal(resolveLogLevel({} as NodeJS.ProcessEnv), "info");
  assert.equal(resolveLogLevel({ LOG_LEVEL: "debug" } as NodeJS.ProcessEnv), "debug");
  assert.equal(resolveLogLevel({ LOG_LEVEL: "error" } as NodeJS.ProcessEnv), "error");

  // `config/env.ts` is where an invalid value fails startup by name. This
  // module only reads, and must never throw while doing it.
  assert.equal(resolveLogLevel({ LOG_LEVEL: "nonsense" } as NodeJS.ProcessEnv), "info");
  assert.equal(resolveLogLevel({ LOG_LEVEL: "" } as NodeJS.ProcessEnv), "info");
});

test("getLogger memoises one logger and resetLogger replaces it", () => {
  const original = getLogger();

  assert.equal(getLogger(), original, "the application logger is built once");

  const captured: Captured[] = [];
  resetLogger(createLogger("debug", { sink: collectingSink(captured) }));

  try {
    getLogger().debug("injected");
    assert.equal(parsed(captured)[0]!.message, "injected");
  } finally {
    resetLogger();
  }
});

test("the default sink keeps one console function per level, preserving every pre-Milestone-28 capture point", () => {
  // Approved decision D11. Suites capture failure paths by replacing
  // `console.error` *and* `console.warn` (`silenceConsoleError` /
  // `silenceConsoleWarn`). Collapsing warn onto console.error would blind the
  // latter silently, so the pairing is pinned here.
  const original = {
    error: console.error,
    warn: console.warn,
    info: console.info,
    debug: console.debug
  };
  const captured: Record<string, string[]> = { error: [], warn: [], info: [], debug: [] };

  console.error = (line: string) => captured.error!.push(line);
  console.warn = (line: string) => captured.warn!.push(line);
  console.info = (line: string) => captured.info!.push(line);
  console.debug = (line: string) => captured.debug!.push(line);

  try {
    const logger = createLogger("debug");

    logger.error("e", { requestId: "r1" });
    logger.warn("w", { requestId: "r2" });
    logger.info("i", { requestId: "r3" });
    logger.debug("d", { requestId: "r4" });
  } finally {
    console.error = original.error;
    console.warn = original.warn;
    console.info = original.info;
    console.debug = original.debug;
  }

  for (const level of LOG_LEVELS) {
    assert.equal(captured[level]!.length, 1, `console.${level} should have received exactly one line`);
    assert.equal((JSON.parse(captured[level]![0]!) as { severity: string }).severity, level);
  }
});
