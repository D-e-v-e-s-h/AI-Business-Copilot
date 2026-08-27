import { z } from "zod";

/**
 * Operational logging — Architecture_Design.excalidraw, "📘 Operational Logging"
 * (Milestone 28).
 *
 * Structured application diagnostics and request correlation, in JSON Lines, to
 * stdout/stderr only. **Operational logs are not `activity_logs`**: the
 * Excalidraw states the separation outright on both sides. `activity_logs` is
 * the business audit trail — stored in Firestore, company-scoped,
 * permission-controlled and exposed through its own APIs. What this module
 * writes is diagnostic output, never persisted by this backend and never
 * reachable through an API. Nothing here may ever write to Firestore.
 *
 * No logging library is used (approved decision D1). Chapter 2's frozen stack
 * names none, and the M24/M26/M27 precedent is to close a gap without adding a
 * provider or package. What a library would buy — transports, redaction,
 * serializers — is either unwanted (transports: stdout is the contract) or
 * deliberately handled by the type system here instead (redaction).
 *
 * Declared in `config/` rather than inline in `config/env.ts` so it can be used
 * and tested without importing the environment module, which exits the process
 * on invalid configuration — the `config/queue.ts`, `config/storage.ts`,
 * `config/whatsapp.ts` and `config/embedding.ts` precedent. That independence is
 * not merely tidiness here: a logger that could not run until the environment
 * had validated would be unavailable in exactly the situations worth logging.
 */

export const LOG_LEVELS = ["error", "warn", "info", "debug"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * `LOG_LEVEL`, optional, defaulting to `info` — so `debug` is off unless an
 * operator asks for it, and no deployment has to set anything to get the
 * intended behaviour.
 */
export const logLevelSchema = z.enum(LOG_LEVELS).default("info");

/** Lower is more severe; a level is emitted when its rank ≤ the configured rank. */
const LEVEL_RANK: Readonly<Record<LogLevel, number>> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3
};

/**
 * What may accompany a log message: **identifiers only**.
 *
 * This type is the redaction rule, enforced by the compiler rather than by
 * discipline. The Excalidraw's "Never log" list — request/response bodies,
 * query strings, headers, credentials, access tokens, raw error objects,
 * `deliveryDestination`, business-data payloads — is a list of *objects and
 * values*, and none of them can be passed here: an object, an array, a `Buffer`
 * or an `Error` is not assignable to `string | number | boolean`.
 *
 * That deliberately makes the convenient mistake impossible. Logging an error
 * requires taking `name`, `message` and `stack` off it by hand (see
 * `error.middleware.ts`), which is exactly the structured form the architecture
 * permits for unexpected 500s while banning the raw object.
 *
 * `undefined` is allowed and dropped, so an optional identifier — `companyId`
 * on an unauthenticated request — is simply absent rather than `null`.
 */
export type LogContext = Readonly<Record<string, string | number | boolean | undefined>>;

/**
 * The one safe thing to take off a caught `unknown`: its message, as a string.
 *
 * Collected here because `LogContext` makes every call site need it, and
 * because naming it is what keeps the alternative — passing the error itself —
 * from looking like the convenient option. The raw object is on the
 * Excalidraw's "Never log" list; a message is not. Where a stack is wanted too
 * (unexpected 500s only) the caller takes `name`, `message` and `stack`
 * individually, which is the structured form the architecture permits.
 */
export const toErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export interface Logger {
  error(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  debug(message: string, context?: LogContext): void;
}

export type LogStream = "stdout" | "stderr";

/**
 * The frozen destination rule — "stdout/stderr only" — in one place, so a sink
 * cannot disagree with it and a test can assert it directly.
 */
export const STREAM_FOR_LEVEL: Readonly<Record<LogLevel, LogStream>> = {
  error: "stderr",
  warn: "stderr",
  info: "stdout",
  debug: "stdout"
};

export type LogEntry = {
  level: LogLevel;
  stream: LogStream;
  line: string;
};

/** Where a rendered line goes. Injectable so tests collect entries instead. */
export type LogSink = (entry: LogEntry) => void;

/**
 * The default sink writes through `console` rather than `process.stdout.write`
 * (approved decision D11), with **one console function per level**.
 *
 * That pairing is the compatibility guarantee, not an incidental detail. Node
 * already routes `console.error`/`console.warn` to stderr and
 * `console.info`/`console.debug` to stdout, exactly matching
 * `STREAM_FOR_LEVEL` — so going through `console` costs nothing against the
 * frozen destination rule, and it keeps every pre-Milestone-28 capture point
 * working: a suite that replaced `console.error` to observe a failure path
 * still sees it, and the one that replaced `console.warn` to observe the
 * "no recipients resolved" path still sees that. Collapsing `warn` onto
 * `console.error` would have silently blinded the latter.
 */
const consoleSink: LogSink = ({ level, line }) => {
  switch (level) {
    case "error":
      console.error(line);
      break;
    case "warn":
      console.warn(line);
      break;
    case "info":
      console.info(line);
      break;
    case "debug":
      console.debug(line);
      break;
  }
};

/** Never overwritten by context, so a caller cannot forge a severity or a timestamp. */
const RESERVED_KEYS = ["severity", "message", "timestamp"] as const;

/**
 * One JSON object, one line. Context first so the reserved keys below always
 * win, and `undefined` entries dropped so absent optional identifiers do not
 * appear at all.
 *
 * `JSON.stringify` cannot meet a cycle here — `LogContext` admits only scalars —
 * but it can still throw on a `toJSON` that does, or on a BigInt smuggled in
 * through an `any`. A logger that throws would turn a diagnostic into an
 * outage, so the failure degrades to a line that still parses and still says
 * what happened.
 */
const render = (level: LogLevel, message: string, context: LogContext | undefined): string => {
  const payload: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(context ?? {})) {
    if (value !== undefined && !(RESERVED_KEYS as readonly string[]).includes(key)) {
      payload[key] = value;
    }
  }

  payload.severity = level;
  payload.message = message;
  payload.timestamp = new Date().toISOString();

  try {
    return JSON.stringify(payload);
  } catch {
    return JSON.stringify({ severity: level, message, timestamp: new Date().toISOString(), contextSerializable: false });
  }
};

export type CreateLoggerOptions = {
  sink?: LogSink;
};

/**
 * A logger fixed at one level. Pure and injectable: tests build one over a
 * collecting sink and assert on the exact lines, with no global state and no
 * environment.
 */
export const createLogger = (level: LogLevel, options: CreateLoggerOptions = {}): Logger => {
  const sink = options.sink ?? consoleSink;
  const threshold = LEVEL_RANK[level];

  const write = (messageLevel: LogLevel, message: string, context: LogContext | undefined): void => {
    if (LEVEL_RANK[messageLevel] > threshold) {
      return;
    }

    const line = render(messageLevel, message, context);

    // The sink is the last thing that can fail — a closed stdout on a shutting
    // down process, most plausibly. Logging must never be load-bearing (the
    // `RecordActivityUseCase` precedent), so a sink failure is swallowed here
    // rather than propagating into whatever was being logged about.
    try {
      sink({ level: messageLevel, stream: STREAM_FOR_LEVEL[messageLevel], line });
    } catch {
      // Intentionally ignored — see above.
    }
  };

  return {
    error: (message, context) => write("error", message, context),
    warn: (message, context) => write("warn", message, context),
    info: (message, context) => write("info", message, context),
    debug: (message, context) => write("debug", message, context)
  };
};

/**
 * Reads `LOG_LEVEL` straight from `process.env`, falling back to the default on
 * anything unrecognised.
 *
 * `config/env.ts` declares the same schema, so an invalid value still fails
 * startup with a named variable — that is where configuration is *validated*.
 * This module only *reads*, and reads defensively, because it must work before
 * that validation has run and in tests that never load it at all.
 */
export const resolveLogLevel = (source: NodeJS.ProcessEnv = process.env): LogLevel => {
  const parsed = logLevelSchema.safeParse(source.LOG_LEVEL === undefined ? undefined : source.LOG_LEVEL);

  return parsed.success ? parsed.data : "info";
};

let applicationLogger: Logger | undefined;

/**
 * The application-wide logger, built on first use.
 *
 * Lazy rather than a module-level constant so that `LOG_LEVEL` is read after
 * `dotenv` has populated `process.env` (`config/env.ts` imports `dotenv/config`
 * for its side effect), regardless of module evaluation order.
 */
export const getLogger = (): Logger => {
  applicationLogger ??= createLogger(resolveLogLevel());

  return applicationLogger;
};

/**
 * Test seam. Resets the memoised logger so a test can change `LOG_LEVEL` or
 * install a collecting sink and have `getLogger()` reflect it.
 */
export const resetLogger = (replacement?: Logger): void => {
  applicationLogger = replacement;
};

/**
 * The call-site façade. `logger.info(...)` reads better than
 * `getLogger().info(...)` at 30-odd sites, and resolving through `getLogger()`
 * on every call keeps it honest — importing this object never freezes a level
 * or defeats `resetLogger`.
 */
export const logger: Logger = {
  error: (message, context) => getLogger().error(message, context),
  warn: (message, context) => getLogger().warn(message, context),
  info: (message, context) => getLogger().info(message, context),
  debug: (message, context) => getLogger().debug(message, context)
};
