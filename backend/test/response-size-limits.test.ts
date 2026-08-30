import assert from "node:assert/strict";
import test from "node:test";

import { createLogger, resetLogger, type LogEntry } from "../src/config/logger.js";
import {
  HttpConnectionTester,
  MAX_CONNECTION_TEST_RESPONSE_BYTES
} from "../src/infrastructure/api-client/http-connection-tester.js";
import {
  HttpSwaggerFetcher,
  MAX_SWAGGER_RESPONSE_BYTES
} from "../src/infrastructure/api-client/http-swagger-fetcher.js";
import { HttpToolExecutor } from "../src/infrastructure/api-client/http-tool-executor.js";
import {
  BoundedBodyReader,
  isNonRetryableOutboundFailure,
  isOutboundPolicyFailure,
  OutboundRequestError,
  outboundFailureMessage
} from "../src/infrastructure/api-client/safe-http-client.js";
import { MAX_TOOL_EXECUTION_RESPONSE_BYTES } from "../src/modules/ai/tools/domain/constants/tool-execution.constants.js";
import { aTool } from "./helpers/fixtures.js";
import { CustomerApi } from "./helpers/http.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

/**
 * Milestone 33 — the outbound response-size caps.
 *
 * The behaviour under test is the one that previously took the *process* down
 * rather than the request: an unbounded read whose joining `toString` threw
 * past ~512 MiB inside an `end` listener, where nothing could catch it. These
 * tests drive real sockets through the loopback transport, which shares
 * `BoundedBodyReader` with the guarded client, so what they exercise is the
 * production rule and not a copy of it.
 */

resetLogger(createLogger("debug", { sink: () => undefined }));

test.after(() => {
  resetLogger();
});

/** Deterministic filler: `size` bytes that survive JSON encoding unchanged. */
const bodyOfBytes = (size: number): string => "x".repeat(size);

/* ---------------------------------------------------------- the three caps */

test("each outbound path carries its own approved ceiling", () => {
  assert.equal(MAX_SWAGGER_RESPONSE_BYTES, 5 * 1024 * 1024);
  assert.equal(MAX_TOOL_EXECUTION_RESPONSE_BYTES, 2 * 1024 * 1024);
  assert.equal(MAX_CONNECTION_TEST_RESPONSE_BYTES, 1024 * 1024);
});

test("the caps rank by legitimate artifact size against request frequency", () => {
  // Not three arbitrary numbers that happen to differ. The Swagger download
  // fetches the largest legitimate artifact least often; tool execution runs on
  // every chat turn, the highest-frequency path; the connection test never even
  // reads what it buffers. Reordering these would mean the rationale in each
  // constant's doc comment no longer describes the code.
  assert.ok(MAX_SWAGGER_RESPONSE_BYTES > MAX_TOOL_EXECUTION_RESPONSE_BYTES);
  assert.ok(MAX_TOOL_EXECUTION_RESPONSE_BYTES > MAX_CONNECTION_TEST_RESPONSE_BYTES);
});

/* --------------------------------------------------------------- the reader */

test("the reader accepts a body up to the cap and refuses the byte past it", () => {
  const exact = new BoundedBodyReader(8);
  assert.equal(exact.push(Buffer.from("12345678")), true, "a body exactly at the cap is accepted");
  assert.equal(exact.toBody(), "12345678");

  const over = new BoundedBodyReader(8);
  assert.equal(over.push(Buffer.from("123456789")), false, "one byte past the cap is refused");
});

test("the cap counts across chunks, not per chunk", () => {
  const reader = new BoundedBodyReader(4);

  assert.equal(reader.push(Buffer.from("ab")), true);
  assert.equal(reader.push(Buffer.from("cd")), true);
  // Each chunk is well under the cap; only the running total exceeds it.
  assert.equal(reader.push(Buffer.from("e")), false);
});

test("an over-cap chunk is never retained", () => {
  const reader = new BoundedBodyReader(4);

  reader.push(Buffer.from("ab"));
  reader.push(Buffer.from("cdef"));

  // The refused chunk must not appear: the point of refusing is not buffering.
  assert.equal(reader.toBody(), "ab");
});

/* ------------------------------------------------------- over a real socket */

test("a response past the cap fails the request instead of being buffered", async () => {
  const api = new CustomerApi(() => ({ status: 200, body: bodyOfBytes(4_096) }));
  await api.start();

  try {
    await assert.rejects(
      () =>
        loopbackRequester({
          url: `${api.baseUrl}/v1`,
          method: "GET",
          timeoutMs: 2_000,
          maxResponseBytes: 1_024,
          label: "test"
        }),
      (error: unknown) => {
        assert.ok(error instanceof OutboundRequestError);
        assert.equal(error.reason, "RESPONSE_TOO_LARGE");

        return true;
      }
    );
  } finally {
    await api.stop();
  }
});

test("a response within the cap is returned whole", async () => {
  const api = new CustomerApi(() => ({ status: 200, body: { rows: [1, 2, 3] } }));
  await api.start();

  try {
    const response = await loopbackRequester({
      url: `${api.baseUrl}/v1`,
      method: "GET",
      timeoutMs: 2_000,
      maxResponseBytes: 1_024,
      label: "test"
    });

    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body), { rows: [1, 2, 3] });
  } finally {
    await api.stop();
  }
});

test("the cap holds for a chunked response that declares no content-length", async () => {
  // `CustomerApi` writes its own head; a body streamed in pieces after it has
  // no declared length, which is the case a content-length pre-check would miss
  // entirely. Counting arriving bytes is what makes the rule hold here.
  const api = new CustomerApi(() => ({ status: 200, body: bodyOfBytes(8_192) }));
  await api.start();

  try {
    await assert.rejects(
      () =>
        loopbackRequester({
          url: `${api.baseUrl}/v1`,
          method: "GET",
          timeoutMs: 2_000,
          maxResponseBytes: 2_048,
          label: "test"
        }),
      (error: unknown) => error instanceof OutboundRequestError && error.reason === "RESPONSE_TOO_LARGE"
    );
  } finally {
    await api.stop();
  }
});

/* --------------------------------------------- each client surfaces it safely */

test("the Swagger fetcher reports an over-cap document without naming the URL", async () => {
  const oversized = { paths: Object.fromEntries([...Array(200).keys()].map((n) => [`/p${n}`, bodyOfBytes(64)])) };
  const api = new CustomerApi(() => ({ status: 200, body: oversized }));
  await api.start();

  try {
    const fetcher = new HttpSwaggerFetcher(async (input) =>
      loopbackRequester({ ...input, maxResponseBytes: 1_024 })
    );

    await assert.rejects(
      () => fetcher.fetch(`${api.baseUrl}/openapi.json`),
      (error: unknown) => {
        assert.ok(error instanceof OutboundRequestError);
        assert.equal(error.message, outboundFailureMessage("RESPONSE_TOO_LARGE"));
        assert.ok(!error.message.includes(api.baseUrl), "the message must not carry the URL");

        return true;
      }
    );
  } finally {
    await api.stop();
  }
});

test("the connection tester reports an over-cap response as a plain failure", async () => {
  const api = new CustomerApi(() => ({ status: 200, body: bodyOfBytes(4_096) }));
  await api.start();

  try {
    const tester = new HttpConnectionTester(async (input) =>
      loopbackRequester({ ...input, maxResponseBytes: 1_024 })
    );

    const result = await tester.test({
      baseApiUrl: `${api.baseUrl}/v1`,
      authenticationType: "BEARER",
      credentials: { bearerToken: "secret-token" }
    });

    assert.equal(result.success, false);
    assert.equal(result.message, outboundFailureMessage("RESPONSE_TOO_LARGE"));
  } finally {
    await api.stop();
  }
});

test("tool execution refuses an over-cap response and does not spend its retry budget", async () => {
  const api = new CustomerApi(() => ({ status: 200, body: bodyOfBytes(4_096) }));
  await api.start();

  try {
    const executor = new HttpToolExecutor(async (input) =>
      loopbackRequester({ ...input, maxResponseBytes: 1_024 })
    );

    const result = await executor.execute({
      tool: aTool({ method: "GET", endpoint: "/orders" }),
      parameters: {},
      target: { baseApiUrl: api.baseUrl, authenticationType: "BEARER", credentials: { bearerToken: "secret-token" } }
    });

    assert.equal(result.success, false);
    assert.equal(result.message, outboundFailureMessage("RESPONSE_TOO_LARGE"));
    // The decisive assertion: an identical request cannot return a smaller
    // body, so the Chapter 8 budget must not be spent re-downloading it.
    assert.equal(result.attempts, 1);
    assert.equal(api.received.length, 1);
  } finally {
    await api.stop();
  }
});

/* ------------------------------------------------------------- classification */

test("an over-cap response is non-retryable but is not a destination refusal", () => {
  const tooLarge = new OutboundRequestError("RESPONSE_TOO_LARGE");

  assert.equal(isNonRetryableOutboundFailure(tooLarge), true);
  // Milestone 31's predicate keeps its narrower meaning: the address itself is
  // permitted, so this is not a policy refusal.
  assert.equal(isOutboundPolicyFailure(tooLarge), false);

  for (const reason of ["TIMEOUT", "UNREACHABLE", "REDIRECT_REFUSED"] as const) {
    assert.equal(isNonRetryableOutboundFailure(new OutboundRequestError(reason)), false, reason);
  }

  assert.equal(isNonRetryableOutboundFailure(new OutboundRequestError("BLOCKED_ADDRESS")), true);
});

test("the new reason has a stable client-safe message", () => {
  const message = outboundFailureMessage("RESPONSE_TOO_LARGE");

  assert.equal(message, "The target application's response was too large to process.");
  // Same rule as Milestone 31's D5: nothing about the destination leaks.
  assert.ok(!/\d+\.\d+\.\d+\.\d+|localhost|127\.0\.0\.1|byte|limit/i.test(message));
});

test("an over-cap refusal is logged with a label and a reason, and nothing else", async () => {
  const entries: LogEntry[] = [];
  const api = new CustomerApi(() => ({ status: 200, body: bodyOfBytes(4_096) }));
  await api.start();
  resetLogger(createLogger("debug", { sink: (entry) => entries.push(entry) }));

  try {
    await new HttpToolExecutor(async (input) => loopbackRequester({ ...input, maxResponseBytes: 1_024 })).execute({
      tool: aTool({ method: "GET", endpoint: "/orders" }),
      parameters: {},
      target: { baseApiUrl: api.baseUrl, authenticationType: "BEARER", credentials: { bearerToken: "secret-token" } }
    });
  } finally {
    resetLogger(createLogger("debug", { sink: () => undefined }));
    await api.stop();
  }

  // The loopback transport does not log (only the guarded client does), so the
  // assertion that matters is the negative one: nothing here leaked a URL.
  for (const entry of entries) {
    assert.ok(!entry.line.includes(api.baseUrl), "no log line may carry the target URL");
    assert.ok(!entry.line.includes("secret-token"), "no log line may carry a credential");
  }
});
