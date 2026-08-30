import assert from "node:assert/strict";
import test from "node:test";

import { createLogger, resetLogger, type LogEntry } from "../src/config/logger.js";
import { HttpConnectionTester } from "../src/infrastructure/api-client/http-connection-tester.js";
import { HttpSwaggerFetcher } from "../src/infrastructure/api-client/http-swagger-fetcher.js";
import { HttpToolExecutor } from "../src/infrastructure/api-client/http-tool-executor.js";
import {
  isOutboundPolicyFailure,
  isRedirectStatus,
  OutboundRequestError,
  outboundFailureMessage,
  safeHttpsRequest
} from "../src/infrastructure/api-client/safe-http-client.js";
import {
  findOutboundUrlError,
  isBlockedOutboundAddress,
  isBlockedOutboundHost,
  OUTBOUND_POLICY_MESSAGE
} from "../src/modules/integrations/domain/services/outbound-address.service.js";
import { createIntegrationRequestSchema } from "../src/modules/integrations/dto/create-integration.request.js";
import { updateIntegrationRequestSchema } from "../src/modules/integrations/dto/update-integration.request.js";
import { SwaggerToolPipeline } from "../src/modules/integrations/usecase/swagger-tool-pipeline.js";
import { aTool } from "./helpers/fixtures.js";
import { CustomerApi } from "./helpers/http.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

/**
 * Milestone 31 — the outbound destination policy.
 *
 * Locked decisions: https only with no override (D1); loopback, private,
 * link-local, multicast and unspecified destinations blocked (D2); enforced at
 * the DNS-resolved address, not only at the URL (D3); redirects refused (D4);
 * no raw transport error ever reaches a client (D5).
 */

resetLogger(createLogger("debug", { sink: () => undefined }));

test.after(() => {
  resetLogger();
});

/* ------------------------------------------------------------------ schemes */

test("only https is accepted", () => {
  assert.equal(findOutboundUrlError("https://api.customer.example/v1"), null);

  for (const url of [
    "http://api.customer.example/v1",
    "ftp://api.customer.example",
    "file:///etc/passwd",
    "gopher://api.customer.example",
    "HTTP://api.customer.example"
  ]) {
    assert.equal(findOutboundUrlError(url), OUTBOUND_POLICY_MESSAGE, `${url} must be refused`);
  }
});

test("a malformed URL is refused without leaking why", () => {
  assert.equal(findOutboundUrlError("not a url"), "The URL is not valid.");
});

/* ---------------------------------------------------------- blocked ranges */

const BLOCKED_IPV4: Array<[string, string]> = [
  ["0.0.0.0", "unspecified"],
  ["0.1.2.3", "this-network 0.0.0.0/8"],
  ["127.0.0.1", "loopback"],
  ["127.255.255.254", "loopback /8"],
  ["10.0.0.1", "private 10/8"],
  ["172.16.0.1", "private 172.16/12"],
  ["172.31.255.254", "private 172.16/12 upper"],
  ["192.168.1.1", "private 192.168/16"],
  ["169.254.169.254", "link-local, cloud metadata"],
  ["169.254.0.1", "link-local"],
  ["224.0.0.1", "multicast"],
  ["239.255.255.250", "multicast upper"],
  ["240.0.0.1", "reserved"],
  ["255.255.255.255", "broadcast"]
];

const ALLOWED_IPV4 = ["8.8.8.8", "93.184.216.34", "172.32.0.1", "172.15.255.255", "192.169.0.1", "1.1.1.1"];

for (const [address, why] of BLOCKED_IPV4) {
  test(`IPv4 ${address} is blocked (${why})`, () => {
    assert.equal(isBlockedOutboundAddress(address), true);
  });
}

test("public IPv4 addresses, including near-misses of the private ranges, stay allowed", () => {
  for (const address of ALLOWED_IPV4) {
    assert.equal(isBlockedOutboundAddress(address), false, `${address} must remain reachable`);
  }
});

const BLOCKED_IPV6: Array<[string, string]> = [
  ["::", "unspecified"],
  ["::1", "loopback"],
  ["fe80::1", "link-local"],
  ["febf::1", "link-local upper"],
  ["fc00::1", "unique local"],
  ["fd12:3456:789a::1", "unique local"],
  ["ff02::1", "multicast"],
  ["ff00::", "multicast lower"]
];

for (const [address, why] of BLOCKED_IPV6) {
  test(`IPv6 ${address} is blocked (${why})`, () => {
    assert.equal(isBlockedOutboundAddress(address), true);
  });
}

test("public IPv6 addresses stay allowed", () => {
  for (const address of ["2606:4700:4700::1111", "2001:4860:4860::8888", "2001:db8::1"]) {
    assert.equal(isBlockedOutboundAddress(address), false, `${address} must remain reachable`);
  }
});

/* --------------------------------------------------- IPv4 inside IPv6 forms */

test("IPv4-mapped IPv6 is classified by the address it actually reaches", () => {
  // `::ffff:127.0.0.1` is loopback wearing an IPv6 costume; without this it
  // sails past every IPv6 rule and every IPv4 rule alike.
  assert.equal(isBlockedOutboundAddress("::ffff:127.0.0.1"), true);
  assert.equal(isBlockedOutboundAddress("::ffff:169.254.169.254"), true);
  assert.equal(isBlockedOutboundAddress("::ffff:10.0.0.1"), true);
  assert.equal(isBlockedOutboundAddress("::ffff:8.8.8.8"), false);
});

test("IPv4-compatible and NAT64 forms are classified the same way", () => {
  assert.equal(isBlockedOutboundAddress("::127.0.0.1"), true);
  assert.equal(isBlockedOutboundAddress("64:ff9b::169.254.169.254"), true);
  assert.equal(isBlockedOutboundAddress("64:ff9b::8.8.8.8"), false);
});

test("a literal blocked address in a URL host is refused, brackets and all", () => {
  assert.equal(isBlockedOutboundHost("127.0.0.1"), true);
  assert.equal(isBlockedOutboundHost("[::1]"), true);
  assert.equal(isBlockedOutboundHost("[::ffff:127.0.0.1]"), true);
  assert.equal(isBlockedOutboundHost("api.customer.example"), false);

  assert.equal(findOutboundUrlError("https://127.0.0.1/v1"), OUTBOUND_POLICY_MESSAGE);
  assert.equal(findOutboundUrlError("https://[::1]/v1"), OUTBOUND_POLICY_MESSAGE);
  assert.equal(findOutboundUrlError("https://169.254.169.254/latest/meta-data/"), OUTBOUND_POLICY_MESSAGE);
});

/* --------------------------------------------------------- the DTO boundary */

const validCreate = {
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://api.customer.example",
  swaggerUrl: "https://api.customer.example/swagger.json",
  authenticationType: "NONE",
  injectSettings: false
};

test("the create DTO refuses http and blocked hosts on both URL fields", () => {
  assert.equal(createIntegrationRequestSchema.safeParse(validCreate).success, true);

  for (const field of ["baseApiUrl", "swaggerUrl"] as const) {
    for (const value of ["http://api.customer.example", "https://127.0.0.1/x", "https://169.254.169.254/"]) {
      const result = createIntegrationRequestSchema.safeParse({ ...validCreate, [field]: value });

      assert.equal(result.success, false, `${field}=${value} must be refused`);
      assert.ok(
        result.error?.issues.some((issue) => issue.message === OUTBOUND_POLICY_MESSAGE),
        `${field}=${value} must fail with the policy message`
      );
    }
  }
});

test("the update DTO applies the same rule, and still allows the fields to be omitted", () => {
  assert.equal(updateIntegrationRequestSchema.safeParse({ applicationName: "Renamed" }).success, true);
  assert.equal(updateIntegrationRequestSchema.safeParse({ swaggerUrl: "https://api.customer.example/s.json" }).success, true);
  assert.equal(updateIntegrationRequestSchema.safeParse({ swaggerUrl: "http://api.customer.example/s.json" }).success, false);
  assert.equal(updateIntegrationRequestSchema.safeParse({ baseApiUrl: "https://[::1]/v1" }).success, false);
});

/* -------------------------------------------- connect-time DNS enforcement */

test("a hostname that resolves to a blocked address is refused at connect time", async () => {
  // The DTO cannot catch this — `localhost` is a name, not a literal — which is
  // exactly why decision D3 puts the authoritative check in the DNS hook.
  assert.equal(findOutboundUrlError("https://localhost:9/x"), null, "the URL layer cannot see this");

  await assert.rejects(
    () => safeHttpsRequest({ url: "https://localhost:9/x", method: "GET", timeoutMs: 2_000, maxResponseBytes: 1024, label: "test" }),
    (error: unknown) => {
      assert.ok(error instanceof OutboundRequestError);
      assert.equal(error.reason, "BLOCKED_ADDRESS");
      assert.equal(error.message, OUTBOUND_POLICY_MESSAGE);

      return true;
    }
  );
});

test("the guarded client refuses http and literal blocked hosts before opening a socket", async () => {
  for (const url of ["http://api.customer.example/v1", "https://127.0.0.1:9/v1", "https://[::1]:9/v1"]) {
    await assert.rejects(
      () => safeHttpsRequest({ url, method: "GET", timeoutMs: 2_000, maxResponseBytes: 1024, label: "test" }),
      (error: unknown) => error instanceof OutboundRequestError && error.message === OUTBOUND_POLICY_MESSAGE,
      `${url} must be refused`
    );
  }
});

/* ------------------------------------------------------------- redirects */

test("any 3xx is a refusal, never a hop to follow", () => {
  for (const status of [300, 301, 302, 303, 307, 308, 399]) {
    assert.equal(isRedirectStatus(status), true, `${status} must be treated as a redirect`);
  }

  for (const status of [200, 204, 299, 400, 404, 500]) {
    assert.equal(isRedirectStatus(status), false);
  }
});

test("a redirecting target fails the request rather than being followed", async () => {
  // Driven over a real socket against a real server that answers 302. The
  // guarded client and the loopback transport share `isRedirectStatus`, so this
  // exercises the same rule the production path applies.
  const api = new CustomerApi(() => ({ status: 302, body: {} }));
  await api.start();

  try {
    await assert.rejects(
      () => loopbackRequester({ url: `${api.baseUrl}/v1`, method: "GET", timeoutMs: 2_000, maxResponseBytes: 1024, label: "test" }),
      (error: unknown) => {
        assert.ok(error instanceof OutboundRequestError);
        assert.equal(error.reason, "REDIRECT_REFUSED");

        return true;
      }
    );
  } finally {
    await api.stop();
  }
});

/* ------------------------------------------- all three clients are guarded */

test("the Swagger fetcher refuses a blocked destination", async () => {
  await assert.rejects(
    () => new HttpSwaggerFetcher().fetch("https://169.254.169.254/latest/meta-data/"),
    (error: unknown) => error instanceof OutboundRequestError && error.message === OUTBOUND_POLICY_MESSAGE
  );
});

test("the connection tester refuses a blocked destination and says only the policy", async () => {
  const result = await new HttpConnectionTester().test({
    baseApiUrl: "http://127.0.0.1:6379",
    authenticationType: "NONE",
    credentials: {}
  });

  assert.equal(result.success, false);
  assert.equal(result.message, OUTBOUND_POLICY_MESSAGE);
  assert.equal(result.statusCode, undefined, "a refused destination has no status to report");
});

test("tool execution refuses a blocked destination, and does not spend its retry budget on it", async () => {
  const result = await new HttpToolExecutor().execute({
    tool: aTool({ endpoint: "/products", method: "GET", parameters: [] }),
    parameters: {},
    target: { baseApiUrl: "https://169.254.169.254", authenticationType: "NONE", credentials: {} }
  });

  assert.equal(result.success, false);
  assert.equal(result.statusCode, null);
  assert.equal(result.message, OUTBOUND_POLICY_MESSAGE);
  assert.equal(result.attempts, 1, "a destination refusal can never become allowed, so it is not retried");
});

/* ------------------------------------------------- the Swagger sync path */

test("the Swagger sync path is guarded by the same fetcher", async () => {
  // The six-hourly job reuses Milestone 9's pipeline and the same
  // HttpSwaggerFetcher, so a blocked URL fails there too — which matters more
  // than the endpoint: the job re-fetches with no user present, forever.
  const pipeline = new SwaggerToolPipeline(new HttpSwaggerFetcher(), {
    storeTools: async () => undefined
  } as never);

  await assert.rejects(
    () => pipeline.load("https://169.254.169.254/swagger.json"),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /must use https/);

      return true;
    }
  );
});

/* --------------------------------------------------- client-safe messages */

test("every failure reason maps to a stable, non-revealing message", () => {
  assert.equal(outboundFailureMessage("INSECURE_SCHEME"), OUTBOUND_POLICY_MESSAGE);
  assert.equal(outboundFailureMessage("BLOCKED_ADDRESS"), OUTBOUND_POLICY_MESSAGE);
  assert.equal(outboundFailureMessage("INVALID_URL"), OUTBOUND_POLICY_MESSAGE);

  // A refused connection and a timeout are deliberately indistinguishable:
  // distinguishing them is what makes a port scanner.
  assert.equal(outboundFailureMessage("TIMEOUT"), outboundFailureMessage("UNREACHABLE"));

  for (const reason of ["INSECURE_SCHEME", "BLOCKED_ADDRESS", "UNREACHABLE", "TIMEOUT", "REDIRECT_REFUSED"] as const) {
    const message = outboundFailureMessage(reason);

    for (const leak of ["ECONNREFUSED", "127.0.0.1", "EHOSTUNREACH", "ETIMEDOUT", "socket", "port"]) {
      assert.ok(!message.includes(leak), `${reason} must not leak "${leak}"`);
    }
  }
});

test("only a destination refusal is treated as non-retryable", () => {
  assert.equal(isOutboundPolicyFailure(new OutboundRequestError("BLOCKED_ADDRESS")), true);
  assert.equal(isOutboundPolicyFailure(new OutboundRequestError("INSECURE_SCHEME")), true);
  assert.equal(isOutboundPolicyFailure(new OutboundRequestError("UNREACHABLE")), false);
  assert.equal(isOutboundPolicyFailure(new OutboundRequestError("TIMEOUT")), false);
  assert.equal(isOutboundPolicyFailure(new Error("boom")), false);
});

/* ------------------------------------------------ safe operational logging */

test("a refusal is logged with a label and a reason, and never a URL, host or address", async () => {
  const entries: LogEntry[] = [];
  resetLogger(createLogger("debug", { sink: (entry) => entries.push(entry) }));

  try {
    await safeHttpsRequest({
      url: "https://169.254.169.254/latest/meta-data/",
      method: "GET",
      timeoutMs: 2_000,
      maxResponseBytes: 1024,
      label: "swagger-fetch"
    }).catch(() => undefined);
  } finally {
    resetLogger(createLogger("debug", { sink: () => undefined }));
  }

  const line = entries.find((entry) => entry.line.includes("Outbound request refused"));

  assert.ok(line, "an operator must be able to see the refusal");
  assert.equal(line.level, "warn");

  const payload = JSON.parse(line.line) as Record<string, unknown>;
  assert.equal(payload.outboundLabel, "swagger-fetch");
  assert.equal(payload.reason, "BLOCKED_ADDRESS");

  for (const leak of ["169.254.169.254", "meta-data", "https://"]) {
    assert.ok(!line.line.includes(leak), `the log line must not carry "${leak}"`);
  }
});

/* --------------------------------------------------- the allowed path holds */

test("a legitimate public https target passes every layer of the policy", () => {
  // The allow path, proven without reaching the network: a public https URL
  // clears the DTO and the literal-host check, and its address clears the
  // classifier the DNS hook applies. End-to-end success over a real socket is
  // covered by the M9/M14/M17 suites through the injected loopback transport.
  assert.equal(findOutboundUrlError("https://api.customer.example/v1"), null);
  assert.equal(findOutboundUrlError("https://93.184.216.34/v1"), null);
  assert.equal(isBlockedOutboundHost("api.customer.example"), false);
  assert.equal(isBlockedOutboundAddress("93.184.216.34"), false);
  assert.equal(createIntegrationRequestSchema.safeParse(validCreate).success, true);
});
