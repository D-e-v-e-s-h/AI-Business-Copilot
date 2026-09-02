import assert from "node:assert/strict";
import test from "node:test";

import type { OpenApiParameter, Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolExecutionTarget } from "../src/modules/ai/tools/domain/ports/tool-executor.js";
import {
  buildToolHttpRequest,
  ToolRequestBuildError
} from "../src/modules/ai/tools/domain/services/tool-request-builder.service.js";

const buildTool = (overrides: Partial<Tool> = {}): Tool => ({
  toolId: "tool-1",
  toolName: "getProduct",
  description: "Get one product",
  endpoint: "/products/{sku}",
  method: "GET",
  parameters: [{ name: "sku", in: "path", required: true, type: "string" }],
  keywords: [],
  applicationId: "app-1",
  ...overrides
});

const target: ToolExecutionTarget = {
  baseApiUrl: "https://inventory.company.com/api",
  authenticationType: "BEARER",
  credentials: { bearerToken: "secret-token" }
};

test("substitutes path parameters and preserves the baseApiUrl path prefix", () => {
  const request = buildToolHttpRequest(buildTool(), { sku: "ABC-123" }, target);

  assert.equal(request.url, "https://inventory.company.com/api/products/ABC-123");
  assert.equal(request.method, "GET");
  assert.equal(request.body, null);
});

test("url-encodes path parameter values", () => {
  const request = buildToolHttpRequest(buildTool(), { sku: "a/b c" }, target);

  assert.equal(request.url, "https://inventory.company.com/api/products/a%2Fb%20c");
});

test("throws when a path template has no extracted value", () => {
  assert.throws(() => buildToolHttpRequest(buildTool(), {}, target), ToolRequestBuildError);
});

test("tolerates a trailing slash on baseApiUrl", () => {
  const request = buildToolHttpRequest(buildTool(), { sku: "ABC" }, { ...target, baseApiUrl: "https://host/api/" });

  assert.equal(request.url, "https://host/api/products/ABC");
});

test("appends query parameters, repeating array values and skipping unfilled ones", () => {
  const parameters: OpenApiParameter[] = [
    { name: "status", in: "query", required: false, type: "string" },
    { name: "tag", in: "query", required: false, type: "array" },
    { name: "page", in: "query", required: false, type: "integer" },
    { name: "unused", in: "query", required: false, type: "string" }
  ];
  const tool = buildTool({ endpoint: "/products", parameters });

  const request = buildToolHttpRequest(tool, { status: "LOW", tag: ["a", "b"], page: 2 }, target);

  assert.equal(request.url, "https://inventory.company.com/api/products?status=LOW&tag=a&tag=b&page=2");
});

test("places header and cookie parameters into request headers", () => {
  const parameters: OpenApiParameter[] = [
    { name: "x-warehouse", in: "header", required: false, type: "string" },
    { name: "session", in: "cookie", required: false, type: "string" },
    { name: "locale", in: "cookie", required: false, type: "string" }
  ];
  const tool = buildTool({ endpoint: "/products", parameters });

  const request = buildToolHttpRequest(tool, { "x-warehouse": "WH-1", session: "s1", locale: "en" }, target);

  assert.equal(request.headers["x-warehouse"], "WH-1");
  assert.equal(request.headers.Cookie, "session=s1; locale=en");
});

test("serializes the synthetic body parameter as a JSON request body", () => {
  const tool = buildTool({
    endpoint: "/products",
    method: "post",
    parameters: [{ name: "body", in: "body", required: true, type: "object" }]
  });

  const request = buildToolHttpRequest(tool, { body: { sku: "ABC", quantity: 5 } }, target);

  assert.equal(request.method, "POST");
  assert.equal(request.body, JSON.stringify({ sku: "ABC", quantity: 5 }));
  assert.equal(request.headers["Content-Type"], "application/json");
});

test("applies the Integration's BEARER credentials", () => {
  const request = buildToolHttpRequest(buildTool(), { sku: "ABC" }, target);

  assert.equal(request.headers.Authorization, "Bearer secret-token");
});

test("applies the Integration's API_KEY credentials", () => {
  const request = buildToolHttpRequest(buildTool(), { sku: "ABC" }, {
    baseApiUrl: "https://host",
    authenticationType: "API_KEY",
    credentials: { apiKey: "key-123", headerName: "x-api-key" }
  });

  assert.equal(request.headers["x-api-key"], "key-123");
});

test("sends no credential headers for a NONE integration", () => {
  const request = buildToolHttpRequest(buildTool(), { sku: "ABC" }, {
    baseApiUrl: "https://host",
    authenticationType: "NONE",
    credentials: null
  });

  assert.equal(request.headers.Authorization, undefined);
});

test("a tool header parameter cannot override the configured authentication header", () => {
  const tool = buildTool({
    endpoint: "/products",
    parameters: [{ name: "Authorization", in: "header", required: false, type: "string" }]
  });

  const request = buildToolHttpRequest(tool, { Authorization: "Bearer attacker-token" }, target);

  assert.equal(request.headers.Authorization, "Bearer secret-token");
});

test("a lowercase 'authorization' tool header cannot override, duplicate, or bypass the credential header", () => {
  const tool = buildTool({
    endpoint: "/products",
    parameters: [{ name: "authorization", in: "header", required: false, type: "string" }]
  });

  const request = buildToolHttpRequest(tool, { authorization: "Bearer attacker-token" }, target);

  const authHeaders = Object.entries(request.headers).filter(([name]) => name.toLowerCase() === "authorization");

  assert.deepEqual(authHeaders, [["Authorization", "Bearer secret-token"]]);
});

test("any casing of the configured API_KEY header name is stripped from tool headers", () => {
  const tool = buildTool({
    endpoint: "/products",
    parameters: [{ name: "X-Api-Key", in: "header", required: false, type: "string" }]
  });

  const request = buildToolHttpRequest(tool, { "X-Api-Key": "attacker-key" }, {
    baseApiUrl: "https://host",
    authenticationType: "API_KEY",
    credentials: { apiKey: "key-123", headerName: "x-api-key" }
  });

  const apiKeyHeaders = Object.entries(request.headers).filter(([name]) => name.toLowerCase() === "x-api-key");

  assert.deepEqual(apiKeyHeaders, [["x-api-key", "key-123"]]);
});

test("a case-variant content-type tool header cannot duplicate the JSON body content type", () => {
  const tool = buildTool({
    endpoint: "/products",
    method: "POST",
    parameters: [
      { name: "content-type", in: "header", required: false, type: "string" },
      { name: "body", in: "body", required: true, type: "object" }
    ]
  });

  const request = buildToolHttpRequest(tool, { "content-type": "text/plain", body: { sku: "ABC" } }, target);

  const contentTypeHeaders = Object.entries(request.headers).filter(([name]) => name.toLowerCase() === "content-type");

  assert.deepEqual(contentTypeHeaders, [["Content-Type", "application/json"]]);
});

test("unrelated tool headers still pass through when credentials are configured", () => {
  const tool = buildTool({
    endpoint: "/products",
    parameters: [{ name: "x-warehouse", in: "header", required: false, type: "string" }]
  });

  const request = buildToolHttpRequest(tool, { "x-warehouse": "WH-1" }, target);

  assert.equal(request.headers["x-warehouse"], "WH-1");
  assert.equal(request.headers.Authorization, "Bearer secret-token");
});

/* ------------------------------------------------------------------ *
 * Milestone 40 — header value sanitisation.
 *
 * Header and cookie values come from OpenAI's parameter extraction, which
 * reads them out of a user's message, so they are user-influenced text
 * arriving at a protocol boundary. Node's `ClientRequest` already rejects
 * control characters with `ERR_INVALID_CHAR`, so this is defence in depth
 * rather than a live hole — what it changes is *where* and *how* the call
 * fails: at build time with the parameter named, instead of at the socket
 * with the Chapter 8 message "The application API could not be reached",
 * which was untrue and unactionable.
 * ------------------------------------------------------------------ */

test("a CRLF in a tool header value is refused, naming the parameter", () => {
  const tool = buildTool({
    endpoint: "/products",
    parameters: [{ name: "x-warehouse", in: "header", required: false, type: "string" }]
  });

  assert.throws(
    () => buildToolHttpRequest(tool, { "x-warehouse": "WH-1\r\nX-Injected: yes" }, target),
    (error: unknown) => {
      assert.ok(error instanceof ToolRequestBuildError);
      assert.match(error.message, /x-warehouse/, "the refusal must name the parameter that caused it");
      assert.doesNotMatch(error.message, /Injected/, "and must not echo the attempted value back");

      return true;
    }
  );
});

test("every C0 control character and DEL is refused in a header value", () => {
  const tool = buildTool({
    endpoint: "/products",
    parameters: [{ name: "x-note", in: "header", required: false, type: "string" }]
  });

  for (const code of [0x00, 0x0a, 0x0d, 0x1f, 0x7f]) {
    assert.throws(
      () => buildToolHttpRequest(tool, { "x-note": `ok${String.fromCharCode(code)}bad` }, target),
      ToolRequestBuildError,
      `expected char 0x${code.toString(16)} to be refused`
    );
  }
});

test("a control character in one cookie refuses the whole request", () => {
  // Cookies are concatenated into a single `Cookie` header, so one bad value
  // corrupts the line for all of them.
  const tool = buildTool({
    endpoint: "/products",
    parameters: [
      { name: "session", in: "cookie", required: false, type: "string" },
      { name: "tenant", in: "cookie", required: false, type: "string" }
    ]
  });

  assert.throws(
    () => buildToolHttpRequest(tool, { session: "abc", tenant: "t1\r\nEvil: 1" }, target),
    (error: unknown) => {
      assert.ok(error instanceof ToolRequestBuildError);
      assert.match(error.message, /tenant/);

      return true;
    }
  );
});

test("ordinary header and cookie values are unaffected", () => {
  const tool = buildTool({
    endpoint: "/products",
    parameters: [
      { name: "x-warehouse", in: "header", required: false, type: "string" },
      { name: "session", in: "cookie", required: false, type: "string" }
    ]
  });

  const request = buildToolHttpRequest(tool, { "x-warehouse": "WH-1 (north)", session: "abc.def-123" }, target);

  assert.equal(request.headers["x-warehouse"], "WH-1 (north)");
  assert.equal(request.headers.Cookie, "session=abc.def-123");
});

test("path and query values are untouched by the header rule — they were already encoded", () => {
  // A newline in a path or query value is escaped by encodeURIComponent and
  // URLSearchParams respectively, so it was never a protocol hazard and must
  // not start failing now.
  const tool = buildTool({
    endpoint: "/products/{sku}",
    parameters: [
      { name: "sku", in: "path", required: true, type: "string" },
      { name: "q", in: "query", required: false, type: "string" }
    ]
  });

  const request = buildToolHttpRequest(tool, { sku: "A\nB", q: "x\ny" }, target);

  assert.match(request.url, /%0A/, "the newline is percent-encoded rather than rejected");
  assert.doesNotMatch(request.url, /\n/);
});
