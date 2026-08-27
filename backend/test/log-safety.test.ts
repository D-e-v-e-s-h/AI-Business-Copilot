import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

/**
 * Milestone 28 — the log-safety drift pin.
 *
 * Architecture_Design.excalidraw "📘 Operational Logging" →
 * "Security / Redaction: Operational logs must contain identifiers only.
 *  Never log: request/response bodies, query strings, headers, credentials,
 *  access tokens, raw error objects, deliveryDestination, business-data
 *  payloads."
 *
 * `LogContext` already makes most of that a compile error — an object, an
 * array or an `Error` is not assignable to `string | number | boolean`. This
 * test covers what a type cannot: a *string* that happens to be a customer's
 * business data, a raw error smuggled through `String(error)`, and the slow
 * drift back to bare `console.*` at a site nobody is watching.
 *
 * It is deliberately a source scan, in the `firestore-indexes.test.ts` (M23)
 * tradition: the rule is about every call site that exists, including ones no
 * test exercises.
 */

const SOURCE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);

    if (statSync(full).isDirectory()) {
      return sourceFiles(full);
    }

    return full.endsWith(".ts") ? [full] : [];
  });

const relative = (file: string): string => path.relative(SOURCE_ROOT, file).split(path.sep).join("/");

const FILES = sourceFiles(SOURCE_ROOT).map((file) => ({ path: relative(file), text: readFileSync(file, "utf8") }));

/** Strips comments, so prose about `console.error` is not mistaken for a call. */
const withoutComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/**
 * The argument text of every `logger.<level>(...)` / `log.<level>(...)` call in
 * a file, extracted by balancing parentheses rather than by regex, so a nested
 * call in the arguments does not truncate the match.
 */
const loggerCalls = (text: string): Array<{ level: string; args: string }> => {
  const calls: Array<{ level: string; args: string }> = [];
  const opener = /\b(?:logger|log)\.(error|warn|info|debug)\(/g;

  let match: RegExpExecArray | null;

  while ((match = opener.exec(text)) !== null) {
    let depth = 1;
    let index = match.index + match[0].length;

    while (index < text.length && depth > 0) {
      const character = text[index];

      if (character === "(") {
        depth += 1;
      } else if (character === ")") {
        depth -= 1;
      }

      index += 1;
    }

    calls.push({ level: match[1]!, args: text.slice(match.index + match[0].length, index - 1) });
  }

  return calls;
};

/** Any value that is a bare error-ish identifier, or a String()/JSON wrapper around one. */
const RAW_ERROR_VALUE =
  /:\s*(?:String\(|JSON\.stringify\()?\s*(?:error|err|e|reason|cause|exception)\s*(?:\)|,|$|\s*\})/;

/** Field *names* the architecture forbids, however the value was produced. */
const FORBIDDEN_KEYS = [
  "body",
  "requestBody",
  "responseBody",
  "payload",
  "headers",
  "authorization",
  "query",
  "queryString",
  "credentials",
  "token",
  "accessToken",
  "apiKey",
  "secret",
  "password",
  "deliveryDestination",
  "metadata",
  "rows",
  "pdf",
  "email",
  "phone",
  "phoneNumber"
];

const forbiddenKeyIn = (context: string): string | undefined =>
  FORBIDDEN_KEYS.find((key) => new RegExp(`(?:^|[{,\\s])${key}\\s*:`).test(context));

/**
 * Values this codebase must never log even though they are strings: a chat
 * message, a notification's text, a report row, a customer's API surface.
 * `error.message` is the one permitted `.message` read — it is the error's own
 * text, not a customer's.
 */
const FORBIDDEN_VALUES = [
  /:\s*\w*\.?message\b(?!\s*\|\|)/,
  /:\s*\w+\.content\b/,
  /:\s*\w+\.swaggerUrl\b/,
  /:\s*\w+\.baseApiUrl\b/,
  /:\s*\w+\.endpoint\b/,
  /:\s*\w+\.credentials\b/,
  /:\s*\w+\.deliveryDestination\b/,
  /:\s*\w+\.aiSummary\b/
];

const forbiddenValueIn = (context: string): string | undefined => {
  for (const pattern of FORBIDDEN_VALUES) {
    const match = pattern.exec(context);

    if (match !== null && !/\b(?:error|normalizedError)\.message\b/.test(match[0])) {
      return match[0].trim();
    }
  }

  return undefined;
};

test("the source tree really does contain logger call sites to check", () => {
  const total = FILES.reduce((sum, file) => sum + loggerCalls(withoutComments(file.text)).length, 0);

  // Guards against this whole suite silently passing because the extractor
  // stopped matching anything.
  assert.ok(total >= 20, `expected the migrated call sites to be found, saw ${total}`);
});

/* ------------------------------------------------------- console migration */

test("no console.* survives in src/, except the two documented places", () => {
  // `config/env.ts` runs before the environment — including LOG_LEVEL — is
  // valid, and exits immediately after. `config/logger.ts` *is* the sink.
  const ALLOWED = new Set(["config/env.ts", "config/logger.ts"]);

  const offenders = FILES.filter(
    (file) => !ALLOWED.has(file.path) && /\bconsole\.(log|info|warn|error|debug|trace)\s*\(/.test(withoutComments(file.text))
  ).map((file) => file.path);

  assert.deepEqual(offenders, [], "these files must log through config/logger.ts");
});

test("config/env.ts holds exactly one console call, and it is the pre-boot failure", () => {
  const envFile = FILES.find((file) => file.path === "config/env.ts");
  assert.ok(envFile);

  const calls = withoutComments(envFile.text).match(/\bconsole\.\w+\s*\(/g) ?? [];
  assert.equal(calls.length, 1);
  assert.match(envFile.text, /console\.error\("Invalid environment configuration:"/);
});

/* ------------------------------------------------------- the message argument */

test("every log message is a plain string literal, never interpolated customer data", () => {
  // A template literal is how identifiers used to be smuggled into the message
  // itself before Milestone 28 (`company=${entry.companyId}`). Identifiers
  // belong in the context object, where they are named fields a parser can read.
  for (const file of FILES) {
    for (const call of loggerCalls(withoutComments(file.text))) {
      const firstArgument = call.args.trimStart();

      assert.match(
        firstArgument,
        /^"[^"]*"/,
        `${file.path}: logger.${call.level} must take a double-quoted string literal message, saw ${firstArgument.slice(0, 60)}`
      );
    }
  }
});

/* --------------------------------------------------------- the context object */

/** The `{ … }` context argument, if the call has one. */
const contextOf = (args: string): string | undefined => {
  const start = args.indexOf("{");

  return start === -1 ? undefined : args.slice(start);
};

test("a log context is a flat object literal — no nested objects, arrays or spreads of unknown shape", () => {
  for (const file of FILES) {
    for (const call of loggerCalls(withoutComments(file.text))) {
      const context = contextOf(call.args);

      if (context === undefined) {
        continue;
      }

      const inner = context.slice(1, context.lastIndexOf("}"));

      assert.equal(
        /\{/.test(inner),
        false,
        `${file.path}: logger.${call.level} passes a nested object — a log context carries identifiers only`
      );
      assert.equal(
        /\[[^\]]/.test(inner),
        false,
        `${file.path}: logger.${call.level} passes an array — a log context carries identifiers only`
      );

      // The single permitted spread is error.middleware.ts's requestContext(),
      // whose own shape is asserted by error.middleware.test.ts.
      const spreads = inner.match(/\.\.\.\s*([A-Za-z]\w*)/g) ?? [];
      for (const spread of spreads) {
        assert.match(
          spread,
          /\.\.\.\s*requestContext/,
          `${file.path}: logger.${call.level} spreads ${spread} into a log context`
        );
      }
    }
  }
});

test("a raw error is never passed as a context value — it goes through toErrorMessage or .name/.message/.stack", () => {
  for (const file of FILES) {
    for (const call of loggerCalls(withoutComments(file.text))) {
      const context = contextOf(call.args);

      if (context === undefined) {
        continue;
      }

      // `toErrorMessage(error)`, `error.message`, `error.name` and
      // `error.stack` are the permitted forms.
      assert.equal(
        RAW_ERROR_VALUE.test(context),
        false,
        `${file.path}: logger.${call.level} appears to pass a raw error object — use toErrorMessage(...)`
      );
    }
  }
});

test("no log context names a field the architecture forbids", () => {
  // Names, not values: a field called `body` or `credentials` is wrong however
  // it was produced. `errorStack` is explicitly permitted — the architecture
  // asks for name, message and stack on an unexpected 500.
  for (const file of FILES) {
    for (const call of loggerCalls(withoutComments(file.text))) {
      const context = contextOf(call.args);
      const offender = context === undefined ? undefined : forbiddenKeyIn(context);

      assert.equal(
        offender,
        undefined,
        `${file.path}: logger.${call.level} logs a "${offender}" field, which the Excalidraw's "Never log" list excludes`
      );
    }
  }
});

test("no log context value reads business data off a domain object", () => {
  for (const file of FILES) {
    for (const call of loggerCalls(withoutComments(file.text))) {
      const context = contextOf(call.args);
      const offender = context === undefined ? undefined : forbiddenValueIn(context);

      assert.equal(
        offender,
        undefined,
        `${file.path}: logger.${call.level} logs ${offender}, which is customer business data`
      );
    }
  }
});

/* ------------------------------------------------------------- the pin itself */

test("the rules above actually reject the violations they describe", () => {
  // A source scan that matches nothing is indistinguishable from a source scan
  // that is broken. Each rule is driven against a crafted violation and against
  // the real shape it must keep accepting.
  assert.equal(RAW_ERROR_VALUE.test("{ companyId, errorMessage: error }"), true);
  assert.equal(RAW_ERROR_VALUE.test("{ errorMessage: String(error) }"), true);
  assert.equal(RAW_ERROR_VALUE.test("{ cause: err }"), true);
  assert.equal(RAW_ERROR_VALUE.test("{ errorMessage: toErrorMessage(error) }"), false);
  assert.equal(RAW_ERROR_VALUE.test("{ errorMessage: error.message, errorStack: error.stack }"), false);

  assert.equal(forbiddenKeyIn("{ requestId, body: summary }"), "body");
  assert.equal(forbiddenKeyIn("{ token: value }"), "token");
  assert.equal(forbiddenKeyIn("{ deliveryDestination: settings.deliveryDestination }"), "deliveryDestination");
  assert.equal(forbiddenKeyIn("{ requestId, method, route, status, durationMs }"), undefined);
  assert.equal(forbiddenKeyIn("{ errorName, errorMessage, errorStack }"), undefined);

  assert.equal(forbiddenValueIn("{ text: entry.message }"), ": entry.message");
  assert.equal(forbiddenValueIn("{ url: integration.swaggerUrl }"), ": integration.swaggerUrl");
  assert.equal(forbiddenValueIn("{ text: notification.content }"), ": notification.content");
  assert.equal(forbiddenValueIn("{ errorMessage: error.message }"), undefined);
  assert.equal(forbiddenValueIn("{ companyId: entry.companyId, userId }"), undefined);

  // And the extractor itself finds a call with a nested call in its arguments.
  const extracted = loggerCalls('logger.error("Failed.", { errorMessage: toErrorMessage(error) });');
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0]!.level, "error");
  assert.equal(extracted[0]!.args, '"Failed.", { errorMessage: toErrorMessage(error) }');
});

/* ------------------------------------------------------- levels are meaningful */

test("nothing logs at debug yet, so the default level loses no information", () => {
  // If a future milestone adds debug logging this test should be updated
  // deliberately — LOG_LEVEL defaults to info, so a debug-only diagnostic is
  // invisible in every environment that has not opted in.
  const debugCalls = FILES.flatMap((file) =>
    loggerCalls(withoutComments(file.text))
      .filter((call) => call.level === "debug")
      .map(() => file.path)
  );

  assert.deepEqual(debugCalls, []);
});
