import { afterEach, describe, expect, it, vi } from "vitest";

import { createRequestId, isValidRequestId } from "./request-id";

/**
 * Milestone 57 — `isValidRequestId` shipped in Milestone 41 with no call site
 * and no test. It has both now: `api-client.ts` applies it to the echoed
 * response header, and this file pins the predicate itself, so a change to the
 * bound is visible here rather than only through a transport test.
 *
 * The pattern is the backend's, character for character
 * (`shared/middleware/logger.middleware.ts`): `[A-Za-z0-9_-]{1,128}`. Anything
 * the backend would refuse and replace on the way in is something this client
 * must refuse and replace on the way out of a response.
 */
describe("isValidRequestId", () => {
  it.each([
    ["a UUID, which is what this client sends", "3f8a1c2e-9b4d-4f6a-8c1e-2d5b7a9f0c34"],
    ["a single character", "a"],
    ["exactly 128 characters", "a".repeat(128)],
    ["every character the class allows", "AZaz09_-"],
    ["the createRequestId fallback shape", "req-m1n2o3-abcdefghij"]
  ])("accepts %s", (_label, value) => {
    expect(isValidRequestId(value)).toBe(true);
  });

  it.each([
    ["the empty string", ""],
    ["129 characters", "a".repeat(129)],
    ["a space", "req 123"],
    ["a tab", "req\t123"],
    ["a newline", "req\n123"],
    ["a carriage return", "req\r123"],
    ["a NUL byte", "req\u0000123"],
    ["a DEL byte", "req\u007f123"],
    ["a double quote", 'req"123'],
    ["a JSON fragment that could forge a log line", '{"level":"error"}'],
    ["a comma-joined pair, which a repeated header produces", "first-id,second-id"],
    ["markup", "<script>alert(1)</script>"],
    ["non-ASCII text", "référence"],
    ["a dot", "req.123"],
    ["a slash", "req/123"],
    ["a colon", "req:123"]
  ])("rejects %s", (_label, value) => {
    expect(isValidRequestId(value)).toBe(false);
  });

  /**
   * The pattern is anchored at both ends. An unanchored one would accept every
   * value above that merely *contains* a legal run, which is every one of them.
   */
  it("matches the whole value rather than a legal substring of it", () => {
    expect(isValidRequestId("valid-part but not this")).toBe(false);
    expect(isValidRequestId("\n valid-part")).toBe(false);
    expect(isValidRequestId("valid-part \n")).toBe(false);
  });
});

describe("createRequestId", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("produces an id the backend will accept rather than replace", () => {
    expect(isValidRequestId(createRequestId())).toBe(true);
  });

  it("produces a different id per call, so two requests never share a correlation id", () => {
    const ids = new Set(Array.from({ length: 100 }, () => createRequestId()));

    expect(ids.size).toBe(100);
  });

  /**
   * `crypto.randomUUID` is unavailable on insecure origins in some browsers, and
   * a customer's page is not necessarily served over HTTPS. The fallback branch
   * is therefore reachable in production and has to satisfy the same bound —
   * otherwise the backend replaces every id from those pages and the widget's
   * "Reference:" line correlates nothing exactly where debugging is hardest.
   */
  it("satisfies the same bound on the fallback branch, with no crypto.randomUUID", () => {
    vi.stubGlobal("crypto", {});

    const id = createRequestId();

    expect(id).toMatch(/^req-/);
    expect(isValidRequestId(id)).toBe(true);
  });

  it("falls back when there is no crypto object at all", () => {
    vi.stubGlobal("crypto", undefined);

    expect(isValidRequestId(createRequestId())).toBe(true);
  });
});
